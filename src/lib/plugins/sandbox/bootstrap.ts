// Source text of the sandbox worker. It runs with no DOM and no Tauri invoke;
// everything reaches the host through the protocol messages.
//
// The worker's frame lets it connect nowhere (frame.ts), so its fetch is
// replaced by one that asks the frame around it, which checks the URL against
// the plugin's declared `network:<host>` permissions and makes the request.
// Nothing this source does decides what is reachable: the plugin's code runs
// in this realm and can replace anything in it. Every other way to reach the
// network or start a scope (XHR, WebSocket, WebSocketStream, EventSource,
// WebTransport, nested workers, importScripts) is removed as well, so that
// wall does not rest on the frame's policy alone.
//
// That frame also gives the worker an origin of its own. What the app's
// origin shares between its pages and workers (BroadcastChannel, Web Locks,
// IndexedDB and the other origin storage, service worker registration) is
// removed here too, for the same reason.
//
// The source is one function scope, which keeps its functions and state off
// the global. The message handler stays reachable (self.onmessage), so init
// is taken once.
//
// Kept as a template string rather than a bundled file so the loader can start
// it from its source text without any build-time coordination.

export function buildWorkerBootstrap(): string {
  return `
(() => {
"use strict";
// Tests shim globalThis and run this source via new Function, where dynamic
// import is unavailable; they inject an importer instead. In a real worker
// the fallback import() is used.
const importModule = globalThis.__glyphSandboxImport || ((u) => import(u));
let callSeq = 0;
const pendingHost = new Map(); // callId -> {resolve, reject}
const commands = new Map();    // id -> run
const exporters = new Map();   // id -> build
const dictionaries = new Map(); // language -> load
let settings = {};
let initialized = false;

// A ctx method the sandbox cannot implement. Named explicitly so the plugin
// author sees which API is unavailable and why, instead of a TypeError.
function sandboxUnavailable(name, reason = "it needs DOM access") {
  return () => {
    throw new Error(
      \`ctx.\${name} is not available to sandboxed plugins: \${reason}. \` +
        \`Set "sandbox": false in the plugin manifest to use it.\`,
    );
  };
}

// The app state APIs (active document, vault, navigation) are not bridged to
// the worker yet.
const APP_CONTEXT_ONLY = "it is only offered in the app context";

function hostCall(message) {
  return new Promise((resolve, reject) => {
    const callId = ++callSeq;
    pendingHost.set(callId, { resolve, reject });
    postMessage({ ...message, callId });
  });
}

// fetch, made by the frame around the worker (frame.ts). The response is
// rebuilt here from what the frame sends; its body is the frame's stream.
const pendingFetch = new Map(); // id -> settle
let fetchSeq = 0;

async function relayedFetch(input, init) {
  const request = new Request(input, init);
  const signal = request.signal;
  signal.throwIfAborted();
  const body = request.body ? await request.arrayBuffer() : undefined;
  signal.throwIfAborted();
  const id = ++fetchSeq;
  const result = await new Promise((resolve, reject) => {
    pendingFetch.set(id, resolve);
    // Heard after the response too: the frame then ends the body's stream.
    signal.addEventListener("abort", () => {
      pendingFetch.delete(id);
      postMessage({ type: "fetch-abort", id });
      reject(signal.reason);
    }, { once: true });
    postMessage({
      type: "fetch",
      id,
      url: request.url,
      method: request.method,
      headers: [...request.headers],
      body,
      integrity: request.integrity,
      cache: request.cache,
    });
  });
  if (!result.ok) throw new TypeError(result.error);
  let answer = result.body;
  if (answer instanceof ReadableStream) {
    // An abort errors the body here at once, dropping what the frame had
    // already sent, as a fetch of the worker's own would.
    const carried = answer.getReader();
    answer = new ReadableStream({
      start(controller) {
        signal.addEventListener("abort", () => {
          controller.error(signal.reason);
          carried.cancel(signal.reason).catch(() => {});
        });
        if (signal.aborted) controller.error(signal.reason);
      },
      async pull(controller) {
        const { done, value } = await carried.read();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel: (reason) => carried.cancel(reason),
    });
  }
  const response = new Response(answer, {
    status: result.status,
    statusText: result.statusText,
    headers: result.headers,
  });
  // A Response built here has no URL; with redirects refused, it is the one asked for.
  Object.defineProperty(response, "url", { value: result.url });
  return response;
}

// Pin \`name\` on \`root\` to \`value\`, non-writable and non-configurable, so
// plugin code can neither delete the pin nor swap the original back in. The
// walk pins every prototype that carries the name too: a getter left there
// could still be called on the object. A pin that does not take throws, which
// fails activation rather than leaving a hole.
function lockProperty(root, name, value) {
  for (let obj = root; obj; obj = Object.getPrototypeOf(obj)) {
    if (obj === root || Object.prototype.hasOwnProperty.call(obj, name)) {
      Object.defineProperty(obj, name, { value, writable: false, configurable: false });
    }
  }
  if (root[name] !== value) throw new Error("could not fence " + name);
}

// Engines keep the constructors on the global itself and fetch, importScripts,
// caches and indexedDB on WorkerGlobalScope.prototype.
function lockGlobal(name, value) {
  lockProperty(globalThis, name, value);
}

function installNetwork() {
  lockGlobal("fetch", relayedFetch);
  // Each reaches the network without the frame (Cache.add fetches), or starts
  // a scope of its own.
  for (const name of [
    "XMLHttpRequest",
    "WebSocket",
    "WebSocketStream",
    "EventSource",
    "WebTransport",
    "Worker",
    "SharedWorker",
    "importScripts",
    "caches",
  ]) {
    lockGlobal(name, undefined);
  }
}

// Each of these is shared with every page and plugin of the app's origin,
// and the host sees none of what crosses it.
function removeSameOriginApis() {
  for (const name of [
    "BroadcastChannel",
    "indexedDB",
    "webkitRequestFileSystem",
    "webkitRequestFileSystemSync",
    "webkitResolveLocalFileSystemURL",
    "webkitResolveLocalFileSystemSyncURL",
  ]) {
    lockGlobal(name, undefined);
  }
  for (const name of ["locks", "serviceWorker", "storage", "storageBuckets"]) {
    lockProperty(globalThis.navigator, name, undefined);
  }
}

function buildContext(init) {
  settings = init.settings;
  return {
    apiVersion: init.apiVersion,
    commands: {
      register(command) {
        commands.set(command.id, command.run);
        postMessage({
          type: "register-command",
          id: command.id,
          title: command.title,
          menu: command.menu,
          shortcut: command.shortcut,
          when: command.when,
          icon: command.icon,
          actionBar: command.actionBar,
        });
        return () => commands.delete(command.id);
      },
    },
    ui: {
      addStyles(css) {
        postMessage({ type: "add-styles", css });
        return () => {};
      },
      addColorScheme(scheme) {
        // Pure data, like site themes: the host registry owns it, and the host
        // drops a malformed one, so a missing scheme is relayed rather than thrown.
        postMessage({
          type: "register-color-scheme",
          id: scheme?.id,
          label: scheme?.label,
          css: scheme?.css,
        });
        return () => {};
      },
      // The other UiRegistryApi methods hand the plugin a live DOM
      // element to mount into, which a worker does not have and cannot be
      // given. So they are refused by name rather than left undefined, where
      // they surfaced as a bare "is not a function" with nothing pointing at
      // the sandbox. A plugin that needs them declares "sandbox": false.
      addStatusBarItem: sandboxUnavailable("ui.addStatusBarItem"),
      addSidebarPanel: sandboxUnavailable("ui.addSidebarPanel"),
      addSettingsPanel: sandboxUnavailable("ui.addSettingsPanel"),
      addWorkspaceSettingsPanel: sandboxUnavailable("ui.addWorkspaceSettingsPanel"),
      openOverlay: sandboxUnavailable("ui.openOverlay"),
      showContextMenu: sandboxUnavailable("ui.showContextMenu"),
      // No element involved, but it drives the app's own Files panel.
      filterFileTree: sandboxUnavailable("ui.filterFileTree", APP_CONTEXT_ONLY),
      registerTabView: sandboxUnavailable("ui.registerTabView"),
      openTab: sandboxUnavailable("ui.openTab", APP_CONTEXT_ONLY),
      onThemeChange: sandboxUnavailable("ui.onThemeChange", APP_CONTEXT_ONLY),
    },
    exporters: {
      register(exporter) {
        exporters.set(exporter.id, exporter.build);
        postMessage({
          type: "register-exporter",
          id: exporter.id,
          label: exporter.label,
          extension: exporter.extension,
        });
        return () => exporters.delete(exporter.id);
      },
      registerSiteTheme(theme) {
        // Pure data: the host owns the registry; worker teardown removes it
        // via the plugin's DisposerBag like every other contribution.
        postMessage({ type: "register-site-theme", id: theme.id, label: theme.label, css: theme.css });
        return () => {};
      },
    },
    documents: {
      registerFileType(fileType) {
        // Array.from would split a string into one-letter extensions.
        if (!Array.isArray(fileType.extensions)) {
          throw new Error("file type extensions must be a non-empty array");
        }
        // Pure data, like site themes: the host registry owns it.
        postMessage({
          type: "register-file-type",
          extensions: Array.from(fileType.extensions, String),
          language: String(fileType.language),
        });
        return () => {};
      },
      registerDocumentView: sandboxUnavailable("documents.registerDocumentView"),
      getActive: sandboxUnavailable("documents.getActive", APP_CONTEXT_ONLY),
      onActiveChange: sandboxUnavailable("documents.onActiveChange", APP_CONTEXT_ONLY),
      // Document content reaches a sandboxed plugin only through an export
      // the user runs; no permission covers reading it at will.
      getRenderedHtml: sandboxUnavailable(
        "documents.getRenderedHtml",
        "it reads the open document without the user running an export",
      ),
      imageUrl: sandboxUnavailable("documents.imageUrl", APP_CONTEXT_ONLY),
    },
    markdown: {
      registerRemarkPlugin: sandboxUnavailable("markdown.registerRemarkPlugin"),
      registerRehypePlugin: sandboxUnavailable("markdown.registerRehypePlugin"),
      registerFencedRenderer: sandboxUnavailable("markdown.registerFencedRenderer"),
      mount: sandboxUnavailable("markdown.mount"),
    },
    workspace: {
      readFile(path) {
        return hostCall({ type: "workspace-read", path });
      },
      listFiles() {
        return hostCall({ type: "workspace-list" });
      },
      getRoot: sandboxUnavailable("workspace.getRoot", APP_CONTEXT_ONLY),
      onChange: sandboxUnavailable("workspace.onChange", APP_CONTEXT_ONLY),
      createFile: sandboxUnavailable("workspace.createFile", APP_CONTEXT_ONLY),
      getSettings: sandboxUnavailable("workspace.getSettings", APP_CONTEXT_ONLY),
      setSettings: sandboxUnavailable("workspace.setSettings", APP_CONTEXT_ONLY),
    },
    vault: {
      graph: sandboxUnavailable("vault.graph", APP_CONTEXT_ONLY),
      backlinks: sandboxUnavailable("vault.backlinks", APP_CONTEXT_ONLY),
      tags: sandboxUnavailable("vault.tags", APP_CONTEXT_ONLY),
      pathsWithTag: sandboxUnavailable("vault.pathsWithTag", APP_CONTEXT_ONLY),
      status: sandboxUnavailable("vault.status", APP_CONTEXT_ONLY),
      onChange: sandboxUnavailable("vault.onChange", APP_CONTEXT_ONLY),
    },
    navigation: {
      openFile: sandboxUnavailable("navigation.openFile", APP_CONTEXT_ONLY),
      openExternal: sandboxUnavailable("navigation.openExternal", APP_CONTEXT_ONLY),
    },
    assets: {
      async readBinary(path) {
        return new Uint8Array(await hostCall({ type: "asset-read", path }));
      },
      async readText(path) {
        const bytes = await hostCall({ type: "asset-read", path });
        return new TextDecoder().decode(new Uint8Array(bytes));
      },
    },
    spellcheck: {
      // Only the picker metadata crosses now; load() stays in the worker and
      // runs on demand, so a dictionary the user never selects is never read.
      registerDictionary(dictionary) {
        dictionaries.set(dictionary.language, dictionary.load);
        postMessage({
          type: "register-dictionary",
          language: dictionary.language,
          label: dictionary.label,
          scripts: dictionary.scripts ? Array.from(dictionary.scripts) : undefined,
        });
        return () => dictionaries.delete(dictionary.language);
      },
      registerEngine: sandboxUnavailable(
        "spellcheck.registerEngine",
        "the editor checks each word at once, without waiting on a worker",
      ),
    },
    settings: {
      get(key) {
        return settings[key];
      },
      set(key, value) {
        settings[key] = value;
        postMessage({ type: "settings-set", key, value });
      },
    },
    // Reading translations needs the app's i18n instance, which a worker has
    // no copy of; registering them (below) still works.
    i18n: {
      t: sandboxUnavailable("i18n.t", "it needs the app's strings"),
      onLanguageChange: sandboxUnavailable("i18n.onLanguageChange", "it needs the app's strings"),
    },
    notify(message) {
      postMessage({ type: "notify", message: String(message) });
    },
    registerTranslations(locale, namespace, resources) {
      postMessage({ type: "register-translations", locale, namespace, resources });
    },
  };
}

onmessage = async (event) => {
  const msg = event.data;
  try {
    if (msg.type === "init") {
      if (initialized) throw new Error("the sandbox is already initialized");
      initialized = true;
      installNetwork();
      removeSameOriginApis();
      const url = "data:text/javascript;base64," +
        btoa(String.fromCharCode(...new TextEncoder().encode(msg.source)));
      const module = await importModule(url);
      const plugin = module && module.default;
      if (!plugin || typeof plugin.activate !== "function") {
        throw new Error("plugin entry must default-export an object with an activate() function");
      }
      await plugin.activate(buildContext(msg));
      postMessage({ type: "activated" });
    } else if (msg.type === "run-command") {
      const run = commands.get(msg.id);
      if (run) await run();
    } else if (msg.type === "build-export") {
      const build = exporters.get(msg.id);
      try {
        const output = await build(msg.bodyHtml, msg.doc);
        postMessage({
          type: "export-result",
          callId: msg.callId,
          ok: true,
          output: typeof output === "string" ? output : Array.from(output),
        });
      } catch (err) {
        postMessage({ type: "export-result", callId: msg.callId, ok: false, error: String(err) });
      }
    } else if (msg.type === "load-dictionary") {
      const load = dictionaries.get(msg.language);
      try {
        if (!load) throw new Error("no dictionary registered for " + msg.language);
        const sources = await load();
        postMessage({
          type: "dictionary-result",
          callId: msg.callId,
          ok: true,
          sources: { aff: String(sources.aff), dic: String(sources.dic) },
        });
      } catch (err) {
        postMessage({
          type: "dictionary-result",
          callId: msg.callId,
          ok: false,
          error: String(err),
        });
      }
    } else if (msg.type === "fetch-result") {
      const settle = pendingFetch.get(msg.id);
      if (settle) {
        pendingFetch.delete(msg.id);
        settle(msg);
      }
    } else if (msg.type === "host-result") {
      const pending = pendingHost.get(msg.callId);
      if (pending) {
        pendingHost.delete(msg.callId);
        if (msg.ok) pending.resolve(msg.value);
        else pending.reject(new Error(msg.error));
      }
    }
  } catch (err) {
    postMessage({ type: "error", message: String(err) });
  }
};
})();
`;
}
