import { PLUGIN_API_VERSION } from "@/lib/plugins/apiVersion";
import type { Disposer } from "@/lib/plugins/disposer";
import type {
  ColorSchemeContribution,
  CommandContribution,
  ExporterContribution,
  FileTypeContribution,
  InstalledPlugin,
  SiteThemeContribution,
} from "@/lib/plugins/types";
import type { DictionaryContribution } from "@/lib/spellcheck/dictionarySources";
import { buildWorkerBootstrap } from "./bootstrap";
import { buildSandboxFrame, spawnInFrame } from "./frame";
import type { HostMessage, WorkerMessage } from "./protocol";

/** The subset of Worker the bridge needs; injectable for tests (jsdom runs no frame). */
export interface WorkerLike {
  postMessage(message: HostMessage): void;
  terminate(): void;
  onmessage: ((event: { data: WorkerMessage }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export type WorkerSpawner = (bootstrapSource: string, permissions: readonly string[]) => WorkerLike;

/** What the sandbox is allowed to do on the host side. All calls are already
 * routed through the owning plugin's DisposerBag by the host. */
export interface SandboxHostApi {
  registerCommand(command: CommandContribution): void;
  addStyles(css: string): void;
  addColorScheme(scheme: ColorSchemeContribution): void;
  registerExporter(exporter: ExporterContribution): void;
  registerSiteTheme(theme: SiteThemeContribution): void;
  registerFileType(fileType: FileTypeContribution): void;
  registerDictionary(dictionary: DictionaryContribution): void;
  notify(message: string): void;
  registerTranslations(locale: string, namespace: string, resources: Record<string, unknown>): void;
  settingsSet(key: string, value: unknown): void;
  workspaceRead(path: string): Promise<string>;
  workspaceList(): Promise<string[]>;
  /** Read one of the plugin's own manifest-declared files. */
  assetRead(path: string): Promise<Uint8Array>;
}

/** Settle a worker-initiated call with a host-result message. */
function respond(worker: WorkerLike, callId: number, result: Promise<unknown>): void {
  result.then(
    (value) => worker.postMessage({ type: "host-result", callId, ok: true, value }),
    (err) => worker.postMessage({ type: "host-result", callId, ok: false, error: String(err) }),
  );
}

const defaultSpawner: WorkerSpawner = (source, permissions) =>
  spawnInFrame(source, buildSandboxFrame(permissions));

/**
 * Run a sandboxed plugin in a worker inside a frame of its own (frame.ts) and
 * bridge its protocol messages onto the host API. Resolves once the worker
 * reports `activated`; rejects on `error`, worker failure, or `signal`
 * aborting first. The returned disposer terminates the worker (the host's
 * DisposerBag removes the registered contributions). Once stopped, by any of
 * these, the calls it had not answered and any made later reject, and its
 * messages are ignored.
 */
export function startSandbox(
  plugin: InstalledPlugin,
  settings: Record<string, unknown>,
  api: SandboxHostApi,
  spawn: WorkerSpawner = defaultSpawner,
  signal?: AbortSignal,
): Promise<Disposer> {
  const permissions = plugin.permissions ?? [];
  const worker = spawn(buildWorkerBootstrap(), permissions);
  let exportSeq = 0;
  const pendingExports = new Map<
    number,
    { resolve: (v: string | Uint8Array) => void; reject: (e: Error) => void }
  >();
  let dictionarySeq = 0;
  const pendingDictionaries = new Map<
    number,
    { resolve: (v: { aff: string; dic: string }) => void; reject: (e: Error) => void }
  >();
  let stopped: Error | undefined;

  // A terminated worker never answers, so nothing may be left waiting on it.
  const stop = () => {
    stopped ??= new Error(`Sandboxed plugin ${plugin.id} stopped`);
    worker.terminate();
    for (const pending of [...pendingExports.values(), ...pendingDictionaries.values()]) {
      pending.reject(stopped);
    }
    pendingExports.clear();
    pendingDictionaries.clear();
  };

  return new Promise<Disposer>((resolve, reject) => {
    let activated = false;
    const fail = (err: Error) => {
      stop();
      reject(err);
    };

    worker.onerror = (event) => {
      if (!activated) fail(new Error(`sandbox worker failed: ${String(event)}`));
    };

    // An activate that never settles would otherwise keep the worker running.
    signal?.addEventListener("abort", () => {
      if (!activated) fail(new Error(`Sandboxed plugin ${plugin.id} was stopped while activating`));
    });

    worker.onmessage = ({ data }) => {
      if (stopped) return;
      switch (data.type) {
        case "activated":
          activated = true;
          resolve(stop);
          break;
        case "error":
          if (!activated) fail(new Error(data.message));
          else console.error(`Sandboxed plugin ${plugin.id} error:`, data.message);
          break;
        case "register-command":
          // Worker data is untrusted: the host lists these strings in menus.
          api.registerCommand({
            id: String(data.id),
            title: String(data.title),
            menu: data.menu,
            shortcut: data.shortcut,
            when: data.when,
            icon: data.icon,
            actionBar: data.actionBar,
            run: () => worker.postMessage({ type: "run-command", id: data.id }),
          });
          break;
        case "add-styles":
          api.addStyles(data.css);
          break;
        case "register-color-scheme":
          // Worker data is untrusted: a malformed scheme is refused, not
          // thrown out of the message handler.
          try {
            api.addColorScheme({ id: data.id, label: data.label, css: data.css });
          } catch (err) {
            console.error(`Sandboxed plugin ${plugin.id} registered a bad color scheme:`, err);
          }
          break;
        case "register-translations":
          api.registerTranslations(data.locale, data.namespace, data.resources);
          break;
        case "notify":
          api.notify(data.message);
          break;
        case "settings-set":
          api.settingsSet(data.key, data.value);
          break;
        case "register-site-theme":
          api.registerSiteTheme({ id: data.id, label: data.label, css: data.css });
          break;
        case "register-file-type":
          // Worker data is untrusted: a malformed file type is refused, not thrown
          // out of the message handler.
          try {
            api.registerFileType({ extensions: data.extensions, language: data.language });
          } catch (err) {
            console.error(`Sandboxed plugin ${plugin.id} registered a bad file type:`, err);
          }
          break;
        case "register-exporter":
          api.registerExporter({
            id: String(data.id),
            label: String(data.label),
            extension: String(data.extension),
            build: (bodyHtml, doc) =>
              new Promise((res, rej) => {
                if (stopped) return rej(stopped);
                const callId = ++exportSeq;
                pendingExports.set(callId, { resolve: res, reject: rej });
                worker.postMessage({ type: "build-export", callId, id: data.id, bodyHtml, doc });
              }),
          });
          break;
        case "export-result": {
          const pending = pendingExports.get(data.callId);
          if (!pending) break;
          pendingExports.delete(data.callId);
          if (data.ok && data.output !== undefined) {
            pending.resolve(
              typeof data.output === "string" ? data.output : new Uint8Array(data.output),
            );
          } else {
            pending.reject(new Error(data.error ?? "export failed"));
          }
          break;
        }
        case "register-dictionary":
          api.registerDictionary({
            language: data.language,
            label: data.label,
            scripts: data.scripts,
            load: () =>
              new Promise((res, rej) => {
                if (stopped) return rej(stopped);
                const callId = ++dictionarySeq;
                pendingDictionaries.set(callId, { resolve: res, reject: rej });
                worker.postMessage({ type: "load-dictionary", callId, language: data.language });
              }),
          });
          break;
        case "dictionary-result": {
          const pending = pendingDictionaries.get(data.callId);
          if (!pending) break;
          pendingDictionaries.delete(data.callId);
          if (data.ok && data.sources) pending.resolve(data.sources);
          else pending.reject(new Error(data.error ?? "dictionary load failed"));
          break;
        }
        case "workspace-read":
          respond(worker, data.callId, api.workspaceRead(data.path));
          break;
        case "workspace-list":
          respond(worker, data.callId, api.workspaceList());
          break;
        case "asset-read":
          respond(
            worker,
            data.callId,
            api.assetRead(data.path).then((bytes) => Array.from(bytes)),
          );
          break;
      }
    };

    worker.postMessage({
      type: "init",
      source: plugin.mainSource,
      apiVersion: PLUGIN_API_VERSION,
      permissions,
      settings,
    });
  });
}
