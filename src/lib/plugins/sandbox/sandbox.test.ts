import { describe, expect, it, vi } from "vitest";
import { PLUGIN_API_VERSION } from "@/lib/plugins/apiVersion";
import type { ExporterContribution, InstalledPlugin } from "@/lib/plugins/types";
import type { DictionaryContribution } from "@/lib/spellcheck/dictionarySources";
import { expectConsole } from "@/test/consoleGuard";
import { FakeWorker } from "@/test/fakeWorker";
import type { SandboxHostApi } from "./sandbox";
import { startSandbox } from "./sandbox";

const plugin: InstalledPlugin = {
  id: "com.x.boxed",
  name: "Boxed",
  version: "1.0.0",
  apiVersion: `^${PLUGIN_API_VERSION}`,
  permissions: ["network:example.com"],
  sandbox: true,
  dir: "/plugins/com.x.boxed",
  mainSource: "export default { activate(){} };",
};

function apiStub(): SandboxHostApi {
  return {
    registerCommand: vi.fn(),
    addStyles: vi.fn(),
    addColorScheme: vi.fn(),
    registerExporter: vi.fn(),
    registerSiteTheme: vi.fn(),
    registerFileType: vi.fn(),
    registerDictionary: vi.fn(),
    notify: vi.fn(),
    registerTranslations: vi.fn(),
    settingsSet: vi.fn(),
    workspaceRead: vi.fn().mockResolvedValue("file text"),
    assetRead: vi.fn().mockResolvedValue(new Uint8Array([7, 8])),
    workspaceList: vi.fn().mockResolvedValue(["/ws/a.md"]),
  };
}

function start(api = apiStub()) {
  const worker = new FakeWorker();
  const promise = startSandbox(plugin, { theme: "dark" }, api, () => worker);
  return { worker, api, promise };
}

async function startActivated(api = apiStub()) {
  const { worker, promise } = start(api);
  worker.emit({ type: "activated" });
  return { worker, api, dispose: await promise };
}

describe("startSandbox", () => {
  it("spawns a real Worker from a blob URL when no spawner is injected", async () => {
    const worker = new FakeWorker();
    const createObjectURL = vi.fn(() => "blob:bootstrap");
    // jsdom has neither Worker nor URL.createObjectURL; stub both.
    // A function expression so `new Worker(...)` can construct it.
    const workerCtor = vi.fn(function fakeWorkerCtor() {
      return worker;
    });
    vi.stubGlobal("Worker", workerCtor);
    const originalCreateObjectURL = URL.createObjectURL;
    URL.createObjectURL = createObjectURL;
    try {
      const promise = startSandbox(plugin, {}, apiStub());
      worker.emit({ type: "activated" });
      await promise;
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(workerCtor).toHaveBeenCalledWith("blob:bootstrap");
      expect(worker.posted[0]).toMatchObject({ type: "init" });
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      vi.unstubAllGlobals();
    }
  });

  it("sends init with source, permissions, and settings, then resolves on activated", async () => {
    const { worker } = await startActivated();
    expect(worker.posted[0]).toEqual({
      type: "init",
      source: plugin.mainSource,
      apiVersion: PLUGIN_API_VERSION,
      permissions: ["network:example.com"],
      settings: { theme: "dark" },
    });
  });

  it("rejects and terminates on an activation error", async () => {
    const { worker, promise } = start();
    worker.emit({ type: "error", message: "boom" });
    await expect(promise).rejects.toThrow("boom");
    expect(worker.terminated).toBe(true);
  });

  it("rejects and terminates when the worker itself fails", async () => {
    const { worker, promise } = start();
    worker.onerror?.("script error");
    await expect(promise).rejects.toThrow("sandbox worker failed");
    expect(worker.terminated).toBe(true);
  });

  it("an abort before activation rejects, terminates, and ignores the worker afterwards", async () => {
    const api = apiStub();
    const worker = new FakeWorker();
    const activation = new AbortController();
    const promise = startSandbox(plugin, {}, api, () => worker, activation.signal);

    activation.abort();
    await expect(promise).rejects.toThrow("stopped while activating");
    expect(worker.terminated).toBe(true);
    worker.emit({ type: "register-command", id: "c1", title: "Late" });
    worker.emit({ type: "activated" });
    expect(api.registerCommand).not.toHaveBeenCalled();
  });

  it("an abort after activation leaves the worker to the disposer", async () => {
    const worker = new FakeWorker();
    const activation = new AbortController();
    const promise = startSandbox(plugin, {}, apiStub(), () => worker, activation.signal);
    worker.emit({ type: "activated" });
    await promise;

    activation.abort();
    expect(worker.terminated).toBe(false);
  });

  it("ignores worker failures after activation", async () => {
    const { worker } = await startActivated();
    worker.onerror?.("late failure");
    expect(worker.terminated).toBe(false);
  });

  it("logs errors after activation instead of rejecting", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const { worker } = await startActivated();
    worker.emit({ type: "error", message: "later" });
    expect(consoleError).toHaveBeenCalledWith("Sandboxed plugin com.x.boxed error:", "later");
    consoleError.mockRestore();
  });

  it("the disposer terminates the worker", async () => {
    const { worker, dispose } = await startActivated();
    dispose();
    expect(worker.terminated).toBe(true);
  });

  it("rejects the calls a disposed worker had not answered, and any made later", async () => {
    const { worker, api, dispose } = await startActivated();
    worker.emit({ type: "register-dictionary", language: "en", label: "English" });
    worker.emit({ type: "register-exporter", id: "e1", label: "Text", extension: "txt" });
    const [dictionary] = vi.mocked(api.registerDictionary).mock.calls[0] as [
      DictionaryContribution,
    ];
    const [exporter] = vi.mocked(api.registerExporter).mock.calls[0] as [ExporterContribution];
    const doc = { title: "", css: "", dark: false };
    const loading = dictionary.load();
    const building = exporter.build("a", doc);

    dispose();
    await expect(loading).rejects.toThrow("Sandboxed plugin com.x.boxed stopped");
    await expect(building).rejects.toThrow("Sandboxed plugin com.x.boxed stopped");

    // A posted call would wait on a worker that can no longer answer.
    const posted = worker.posted.length;
    await expect(dictionary.load()).rejects.toThrow("stopped");
    await expect(exporter.build("b", doc)).rejects.toThrow("stopped");
    expect(worker.posted).toHaveLength(posted);
  });

  it("rejects a dictionary load in flight when activation fails", async () => {
    const { worker, api, promise } = start();
    worker.emit({ type: "register-dictionary", language: "en", label: "English" });
    const [dictionary] = vi.mocked(api.registerDictionary).mock.calls[0] as [
      DictionaryContribution,
    ];
    const loading = dictionary.load();

    worker.onerror?.("script error");
    await expect(loading).rejects.toThrow("stopped");
    await expect(promise).rejects.toThrow("sandbox worker failed");
  });

  it("ignores whatever a stopped worker still sends", async () => {
    const { worker, api, dispose } = await startActivated();
    dispose();
    worker.emit({ type: "register-dictionary", language: "en", label: "English" });
    worker.emit({ type: "register-command", id: "c1", title: "Late" });
    worker.emit({ type: "settings-set", key: "a", value: 1 });
    worker.emit({ type: "workspace-list", callId: 1 });

    expect(api.registerDictionary).not.toHaveBeenCalled();
    expect(api.registerCommand).not.toHaveBeenCalled();
    expect(api.settingsSet).not.toHaveBeenCalled();
    expect(api.workspaceList).not.toHaveBeenCalled();
  });

  it("bridges register-command; running it posts run-command", async () => {
    const { worker, api } = await startActivated();
    worker.emit({ type: "register-command", id: "c1", title: "Do it" });
    const [command] = vi.mocked(api.registerCommand).mock.calls[0];
    expect(command.title).toBe("Do it");
    command.run();
    expect(worker.posted).toContainEqual({ type: "run-command", id: "c1" });
  });

  it("lists whatever a worker sends as its strings, never a raw value", async () => {
    const { worker, api } = await startActivated();
    // A worker is untrusted: its payload need not match the protocol's types.
    worker.emit({ type: "register-command", id: 7, title: { toString: () => "T" } } as never);
    worker.emit({ type: "register-exporter", id: 8, label: null, extension: 9 } as never);

    const [command] = vi.mocked(api.registerCommand).mock.calls[0];
    expect(command).toMatchObject({ id: "7", title: "T" });
    const [exporter] = vi.mocked(api.registerExporter).mock.calls[0];
    expect(exporter).toMatchObject({ id: "8", label: "null", extension: "9" });
  });

  it("carries a command's menu placement across the bridge", async () => {
    const { worker, api } = await startActivated();
    worker.emit({ type: "register-command", id: "c1", title: "Present", menu: "view" });
    const [command] = vi.mocked(api.registerCommand).mock.calls[0];
    expect(command.menu).toBe("view");
  });

  it("carries a command's icon and its place on the action bar across the bridge", async () => {
    const { worker, api } = await startActivated();
    worker.emit({
      type: "register-command",
      id: "c1",
      title: "Present",
      icon: "<svg/>",
      actionBar: true,
    });
    const [command] = vi.mocked(api.registerCommand).mock.calls[0];
    expect(command).toMatchObject({ icon: "<svg/>", actionBar: true });
  });

  it("carries a command's shortcut and workspace condition across the bridge", async () => {
    const { worker, api } = await startActivated();
    worker.emit({
      type: "register-command",
      id: "c1",
      title: "Today",
      menu: "file",
      shortcut: "CmdOrCtrl+Shift+T",
      when: "workspace",
    });
    const [command] = vi.mocked(api.registerCommand).mock.calls[0];
    expect(command).toMatchObject({
      menu: "file",
      shortcut: "CmdOrCtrl+Shift+T",
      when: "workspace",
    });
  });

  it("bridges styles, notify, translations, and settings-set", async () => {
    const { worker, api } = await startActivated();
    worker.emit({ type: "add-styles", css: "body{color:red}" });
    worker.emit({ type: "notify", message: "hi" });
    worker.emit({
      type: "register-translations",
      locale: "de",
      namespace: "ns",
      resources: { k: "v" },
    });
    worker.emit({ type: "settings-set", key: "a", value: 1 });
    expect(api.addStyles).toHaveBeenCalledWith("body{color:red}");
    expect(api.notify).toHaveBeenCalledWith("hi");
    expect(api.registerTranslations).toHaveBeenCalledWith("de", "ns", { k: "v" });
    expect(api.settingsSet).toHaveBeenCalledWith("a", 1);
  });

  it("logs and drops a malformed file type instead of throwing out of the bridge", async () => {
    expectConsole(/registered a bad file type/);
    const api = apiStub();
    vi.mocked(api.registerFileType).mockImplementation(() => {
      throw new Error("invalid");
    });
    const { worker } = await startActivated(api);
    expect(() =>
      worker.emit({
        type: "register-file-type",
        extensions: "md" as unknown as string[],
        language: "x",
      }),
    ).not.toThrow();
  });

  it("bridges a color scheme as pure data", async () => {
    const { worker, api } = await startActivated();
    worker.emit({ type: "register-color-scheme", id: "ocean", label: "Ocean", css: ":root{}" });
    expect(api.addColorScheme).toHaveBeenCalledWith({
      id: "ocean",
      label: "Ocean",
      css: ":root{}",
    });
  });

  it("logs and drops a malformed color scheme instead of throwing out of the bridge", async () => {
    expectConsole(/registered a bad color scheme/);
    const api = apiStub();
    vi.mocked(api.addColorScheme).mockImplementation(() => {
      throw new Error("invalid");
    });
    const { worker } = await startActivated(api);
    expect(() =>
      worker.emit({ type: "register-color-scheme", id: "", label: "Ocean", css: "" }),
    ).not.toThrow();
  });

  it("bridges a file type as pure data", async () => {
    const { worker, api } = await startActivated();
    worker.emit({ type: "register-file-type", extensions: ["puml"], language: "plantuml" });
    expect(api.registerFileType).toHaveBeenCalledWith({
      extensions: ["puml"],
      language: "plantuml",
    });
  });

  it("round-trips an exporter build through the worker", async () => {
    const { worker, api } = await startActivated();
    worker.emit({ type: "register-exporter", id: "e1", label: "Text", extension: "txt" });
    const [exporter] = vi.mocked(api.registerExporter).mock.calls[0] as [ExporterContribution];

    const doc = { title: "Talk", css: ".a{}", dark: true };
    const building = exporter.build("<p>hi</p>", doc);
    const request = worker.posted.find((m) => m.type === "build-export");
    expect(request).toMatchObject({ id: "e1", bodyHtml: "<p>hi</p>", doc });
    const callId = (request as { callId: number }).callId;

    worker.emit({ type: "export-result", callId, ok: true, output: "done" });
    await expect(building).resolves.toBe("done");
  });

  it("delivers byte-array export output as Uint8Array and rejects failures", async () => {
    const { worker, api } = await startActivated();
    worker.emit({ type: "register-exporter", id: "e1", label: "Bin", extension: "bin" });
    const [exporter] = vi.mocked(api.registerExporter).mock.calls[0] as [ExporterContribution];
    const doc = { title: "", css: "", dark: false };

    const first = exporter.build("a", doc);
    worker.emit({ type: "export-result", callId: 1, ok: true, output: [1, 2] });
    await expect(first).resolves.toEqual(new Uint8Array([1, 2]));

    const second = exporter.build("b", doc);
    worker.emit({ type: "export-result", callId: 2, ok: false, error: "no bytes" });
    await expect(second).rejects.toThrow("no bytes");

    // An ok result with no output still rejects instead of resolving undefined.
    const third = exporter.build("c", doc);
    worker.emit({ type: "export-result", callId: 3, ok: true });
    await expect(third).rejects.toThrow("export failed");

    // Unknown callId is ignored rather than crashing the bridge.
    worker.emit({ type: "export-result", callId: 99, ok: true, output: "x" });
  });

  it("round-trips a dictionary load through the worker", async () => {
    const { worker, api } = await startActivated();
    worker.emit({
      type: "register-dictionary",
      language: "fa",
      label: "Persian",
      scripts: ["Arab"],
    });
    const [dictionary] = vi.mocked(api.registerDictionary).mock.calls[0] as [
      DictionaryContribution,
    ];
    expect(dictionary).toMatchObject({ language: "fa", label: "Persian", scripts: ["Arab"] });

    // Registering must not read anything: load() only runs once asked.
    expect(worker.posted.some((m) => m.type === "load-dictionary")).toBe(false);

    const loading = dictionary.load();
    const request = worker.posted.find((m) => m.type === "load-dictionary");
    expect(request).toMatchObject({ language: "fa" });

    worker.emit({
      type: "dictionary-result",
      callId: (request as { callId: number }).callId,
      ok: true,
      sources: { aff: "SET UTF-8", dic: "1\nسلام" },
    });
    await expect(loading).resolves.toEqual({ aff: "SET UTF-8", dic: "1\nسلام" });
  });

  it("rejects a failed dictionary load and ignores an unknown callId", async () => {
    const { worker, api } = await startActivated();
    worker.emit({ type: "register-dictionary", language: "fa", label: "Persian" });
    const [dictionary] = vi.mocked(api.registerDictionary).mock.calls[0] as [
      DictionaryContribution,
    ];

    const first = dictionary.load();
    worker.emit({ type: "dictionary-result", callId: 1, ok: false, error: "asset missing" });
    await expect(first).rejects.toThrow("asset missing");

    // An ok result with no sources rejects rather than resolving undefined.
    const second = dictionary.load();
    worker.emit({ type: "dictionary-result", callId: 2, ok: true });
    await expect(second).rejects.toThrow("dictionary load failed");

    worker.emit({ type: "dictionary-result", callId: 99, ok: true, sources: { aff: "", dic: "" } });
  });

  it("answers workspace-read and workspace-list with host-result", async () => {
    const { worker, api } = await startActivated();
    worker.emit({ type: "workspace-read", callId: 1, path: "notes.md" });
    worker.emit({ type: "workspace-list", callId: 2 });
    await vi.waitFor(() => {
      expect(worker.posted).toContainEqual({
        type: "host-result",
        callId: 1,
        ok: true,
        value: "file text",
      });
      expect(worker.posted).toContainEqual({
        type: "host-result",
        callId: 2,
        ok: true,
        value: ["/ws/a.md"],
      });
    });
    expect(api.workspaceRead).toHaveBeenCalledWith("notes.md");
  });

  it("answers asset-read with the plugin's file bytes as a plain array", async () => {
    const { worker, api } = await startActivated();
    worker.emit({ type: "asset-read", callId: 5, path: "assets/data.bin" });
    await vi.waitFor(() => {
      expect(worker.posted).toContainEqual({
        type: "host-result",
        callId: 5,
        ok: true,
        value: [7, 8],
      });
    });
    expect(api.assetRead).toHaveBeenCalledWith("assets/data.bin");
  });

  it("relays workspace failures as error results", async () => {
    const api = apiStub();
    vi.mocked(api.workspaceRead).mockRejectedValue(new Error("requires workspace:read"));
    vi.mocked(api.workspaceList).mockRejectedValue(new Error("no workspace"));
    const { worker } = await startActivated(api);
    worker.emit({ type: "workspace-read", callId: 1, path: "x.md" });
    worker.emit({ type: "workspace-list", callId: 2 });
    await vi.waitFor(() => {
      expect(worker.posted).toContainEqual({
        type: "host-result",
        callId: 1,
        ok: false,
        error: "Error: requires workspace:read",
      });
      expect(worker.posted).toContainEqual({
        type: "host-result",
        callId: 2,
        ok: false,
        error: "Error: no workspace",
      });
    });
  });
});
