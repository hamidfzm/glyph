import { describe, expect, it, vi } from "vitest";
import { buildWorkerBootstrap } from "./bootstrap";
import type { HostMessage, WorkerMessage } from "./protocol";

/**
 * Run the bootstrap source in-process: `onmessage`/`postMessage` become local
 * bindings and `globalThis` is shadowed by a fake object, so the network fence
 * mutates the fake instead of the test runtime. Dynamic import of the data:
 * URL still goes through Node, which supports it natively.
 */
function bootWorker(fetchImpl: typeof fetch = vi.fn()) {
  const posted: WorkerMessage[] = [];
  // Engines keep fetch and importScripts on WorkerGlobalScope.prototype, so
  // the fake keeps them on a prototype too and the fence's walk is exercised.
  const scopePrototype: Record<string, unknown> = { fetch: fetchImpl, importScripts: vi.fn() };
  // A worker's navigator carries these as getters on its prototype, where a
  // plugin could still call one after the instance's own property is gone.
  const navigatorPrototype = Object.defineProperties(
    { userAgent: "test" },
    Object.fromEntries(
      ["locks", "serviceWorker", "storage", "storageBuckets"].map((name) => [
        name,
        { get: () => ({}), configurable: true },
      ]),
    ),
  );
  const importer = vi.fn((url: string) => import(/* @vite-ignore */ url));
  const fakeGlobal: Record<string, unknown> = Object.assign(Object.create(scopePrototype), {
    XMLHttpRequest: vi.fn(),
    WebSocket: vi.fn(),
    WebSocketStream: vi.fn(),
    EventSource: vi.fn(),
    WebTransport: vi.fn(),
    Worker: vi.fn(),
    SharedWorker: vi.fn(),
    caches: {},
    BroadcastChannel: vi.fn(),
    indexedDB: {},
    webkitRequestFileSystem: vi.fn(),
    webkitRequestFileSystemSync: vi.fn(),
    webkitResolveLocalFileSystemURL: vi.fn(),
    webkitResolveLocalFileSystemSyncURL: vi.fn(),
    navigator: Object.create(navigatorPrototype),
    // new Function code has no dynamic-import callback under vitest's VM, so
    // hand the bootstrap this module's importer instead.
    __glyphSandboxImport: importer,
  });
  const run = new Function(
    "postMessage",
    "globalThis",
    `let onmessage; ${buildWorkerBootstrap()}\nreturn onmessage;`,
  );
  const handler = run((m: WorkerMessage) => posted.push(m), fakeGlobal) as (event: {
    data: HostMessage;
  }) => Promise<void>;
  return {
    posted,
    fakeGlobal,
    scopePrototype,
    navigatorPrototype,
    importer,
    send: (data: HostMessage) => handler({ data }),
    typesPosted: () => posted.map((m) => m.type),
  };
}

const init = (
  source: string,
  overrides: Partial<Extract<HostMessage, { type: "init" }>> = {},
): HostMessage => ({
  type: "init",
  source,
  apiVersion: "1.2.0",
  permissions: [],
  settings: {},
  ...overrides,
});

const fullPlugin = `export default {
  activate(ctx) {
    ctx.commands.register({ id: "c1", title: "Cmd", run: () => ctx.notify("ran " + ctx.settings.get("who")) });
    ctx.ui.addStyles("body{}");
    ctx.ui.addColorScheme({ id: "ocean", label: "Ocean", css: ":root{}" });
    ctx.registerTranslations("en", "ns", { k: "v" });
    ctx.settings.set("who", "world");
    ctx.exporters.register({ id: "e1", label: "Upper", extension: "txt", build: async (html) => html.toUpperCase() });
    ctx.exporters.registerSiteTheme({ id: "t1", label: "Theme", css: "body { background: beige }" });
    ctx.documents.registerFileType({ extensions: ["puml"], language: "plantuml" });
  },
}`;

describe("worker bootstrap", () => {
  it("activates a plugin and relays every registration to the host", async () => {
    const w = bootWorker();
    await w.send(init(fullPlugin));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));
    expect(w.posted).toContainEqual({ type: "register-command", id: "c1", title: "Cmd" });
    expect(w.posted).toContainEqual({ type: "add-styles", css: "body{}" });
    expect(w.posted).toContainEqual({
      type: "register-color-scheme",
      id: "ocean",
      label: "Ocean",
      css: ":root{}",
    });
    expect(w.posted).toContainEqual({
      type: "register-translations",
      locale: "en",
      namespace: "ns",
      resources: { k: "v" },
    });
    expect(w.posted).toContainEqual({ type: "settings-set", key: "who", value: "world" });
    expect(w.posted).toContainEqual({
      type: "register-exporter",
      id: "e1",
      label: "Upper",
      extension: "txt",
    });
    expect(w.posted).toContainEqual({
      type: "register-site-theme",
      id: "t1",
      label: "Theme",
      css: "body { background: beige }",
    });
    expect(w.posted).toContainEqual({
      type: "register-file-type",
      extensions: ["puml"],
      language: "plantuml",
    });
  });

  it("runs commands on request, with settings visible to the plugin", async () => {
    const w = bootWorker();
    await w.send(init(fullPlugin));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));
    await w.send({ type: "run-command", id: "c1" });
    // set("who","world") during activate updated the local snapshot.
    await vi.waitFor(() =>
      expect(w.posted).toContainEqual({ type: "notify", message: "ran world" }),
    );
    // Unknown command id is a no-op.
    await w.send({ type: "run-command", id: "ghost" });
  });

  // The entry file of the published com.glyph.dictionary-fa package, verbatim.
  // Before the sandbox context gained ctx.spellcheck this threw during
  // activate, which the host reports as a failed install.
  it("activates the real Persian dictionary plugin and loads it on demand", async () => {
    const w = bootWorker();
    const plugin = `export default {
      activate(ctx) {
        ctx.spellcheck.registerDictionary({
          language: "fa",
          label: "فارسی (Persian)",
          load: async () => ({
            aff: await ctx.assets.readText("assets/fa.aff"),
            dic: await ctx.assets.readText("assets/fa.dic"),
          }),
        });
      },
    };`;
    await w.send(init(plugin));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));
    expect(w.typesPosted()).not.toContain("error");
    expect(w.posted).toContainEqual({
      type: "register-dictionary",
      language: "fa",
      label: "فارسی (Persian)",
      scripts: undefined,
    });
    // Registering reads nothing; the 2.5MB of assets are touched only on demand.
    expect(w.typesPosted()).not.toContain("asset-read");

    void w.send({ type: "load-dictionary", callId: 1, language: "fa" });
    // The plugin awaits its two reads in sequence, so each has to be answered
    // before the next is even requested.
    const answered = new Set<number>();
    for (const path of ["assets/fa.aff", "assets/fa.dic"]) {
      await vi.waitFor(() =>
        expect(
          w.posted.some(
            (m) => m.type === "asset-read" && m.path === path && !answered.has(m.callId),
          ),
        ).toBe(true),
      );
      const read = w.posted.find((m) => m.type === "asset-read" && m.path === path) as Extract<
        WorkerMessage,
        { type: "asset-read" }
      >;
      answered.add(read.callId);
      await w.send({
        type: "host-result",
        callId: read.callId,
        ok: true,
        value: Array.from(new TextEncoder().encode(`data-${read.callId}`)),
      });
    }
    await vi.waitFor(() =>
      expect(w.posted).toContainEqual({
        type: "dictionary-result",
        callId: 1,
        ok: true,
        sources: { aff: "data-1", dic: "data-2" },
      }),
    );
  });

  it("reports a dictionary load failure instead of leaving the host waiting", async () => {
    const w = bootWorker();
    const plugin = `export default {
      activate(ctx) {
        ctx.spellcheck.registerDictionary({
          language: "xx",
          label: "Broken",
          scripts: ["Latn"],
          load: async () => { throw new Error("asset missing"); },
        });
      },
    }`;
    await w.send(init(plugin));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));
    expect(w.posted).toContainEqual({
      type: "register-dictionary",
      language: "xx",
      label: "Broken",
      scripts: ["Latn"],
    });

    await w.send({ type: "load-dictionary", callId: 7, language: "xx" });
    await vi.waitFor(() =>
      expect(w.posted).toContainEqual({
        type: "dictionary-result",
        callId: 7,
        ok: false,
        error: "Error: asset missing",
      }),
    );

    // A language with nothing registered fails the call rather than going quiet.
    await w.send({ type: "load-dictionary", callId: 8, language: "ghost" });
    await vi.waitFor(() =>
      expect(w.posted).toContainEqual({
        type: "dictionary-result",
        callId: 8,
        ok: false,
        error: "Error: no dictionary registered for ghost",
      }),
    );
  });

  it("builds exports and reports build failures", async () => {
    const w = bootWorker();
    const plugin = `export default {
      activate(ctx) {
        ctx.exporters.register({ id: "ok", label: "U", extension: "txt", build: async (h, doc) => h.toUpperCase() + doc.title });
        ctx.exporters.register({ id: "bad", label: "B", extension: "txt", build: async () => { throw new Error("nope"); } });
      },
    }`;
    await w.send(init(plugin));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));

    const doc = { title: "Talk", css: "", dark: false };
    await w.send({ type: "build-export", callId: 1, id: "ok", bodyHtml: "<p>", doc });
    await w.send({ type: "build-export", callId: 2, id: "bad", bodyHtml: "", doc });
    await vi.waitFor(() => {
      expect(w.posted).toContainEqual({
        type: "export-result",
        callId: 1,
        ok: true,
        output: "<P>Talk",
      });
      expect(w.posted).toContainEqual({
        type: "export-result",
        callId: 2,
        ok: false,
        error: "Error: nope",
      });
    });
  });

  it("resolves workspace calls via host-result round trips", async () => {
    const w = bootWorker();
    const plugin = `export default {
      async activate(ctx) {
        const text = await ctx.workspace.readFile("a.md");
        ctx.notify("read:" + text);
        try { await ctx.workspace.listFiles(); } catch (e) { ctx.notify("list:" + e.message); }
      },
    }`;
    const activation = w.send(init(plugin));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("workspace-read"));
    const read = w.posted.find((m) => m.type === "workspace-read") as { callId: number };
    await w.send({ type: "host-result", callId: read.callId, ok: true, value: "hello" });

    await vi.waitFor(() => expect(w.typesPosted()).toContain("workspace-list"));
    const list = w.posted.find((m) => m.type === "workspace-list") as { callId: number };
    await w.send({ type: "host-result", callId: list.callId, ok: false, error: "denied" });

    await activation;
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));
    expect(w.posted).toContainEqual({ type: "notify", message: "read:hello" });
    expect(w.posted).toContainEqual({ type: "notify", message: "list:denied" });
    // A result for an unknown call is ignored.
    await w.send({ type: "host-result", callId: 999, ok: true, value: "" });
  });

  it("relays a command's menu placement", async () => {
    const w = bootWorker();
    await w.send(
      init(
        `export default { activate(ctx) { ctx.commands.register({ id: "show", title: "Show", menu: "view", run() {} }); } }`,
      ),
    );
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));
    expect(w.posted).toContainEqual({
      type: "register-command",
      id: "show",
      title: "Show",
      menu: "view",
    });
  });

  it("relays a command's shortcut and its workspace condition", async () => {
    const w = bootWorker();
    await w.send(
      init(
        `export default { activate(ctx) { ctx.commands.register({ id: "today", title: "Today", menu: "file", shortcut: "CmdOrCtrl+Shift+T", when: "workspace", run() {} }); } }`,
      ),
    );
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));
    expect(w.posted).toContainEqual({
      type: "register-command",
      id: "today",
      title: "Today",
      menu: "file",
      shortcut: "CmdOrCtrl+Shift+T",
      when: "workspace",
    });
  });

  it("relays a command's icon and its place on the action bar", async () => {
    const w = bootWorker();
    await w.send(
      init(
        `export default { activate(ctx) { ctx.commands.register({ id: "show", title: "Show", icon: "<svg/>", actionBar: true, run() {} }); } }`,
      ),
    );
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));
    expect(w.posted).toContainEqual({
      type: "register-command",
      id: "show",
      title: "Show",
      icon: "<svg/>",
      actionBar: true,
    });
  });

  it("refuses to hand a sandboxed plugin the open document at will", async () => {
    const w = bootWorker();
    await w.send(
      init(`export default { async activate(ctx) { await ctx.documents.getRenderedHtml(); } }`),
    );

    await vi.waitFor(() => expect(w.typesPosted()).toContain("error"));
    const error = w.posted.find((m) => m.type === "error") as { message: string };
    expect(error.message).toContain("ctx.documents.getRenderedHtml");
    expect(error.message).toContain("sandboxed plugins");
  });

  it("refuses a spell-check engine by name", async () => {
    const w = bootWorker();
    await w.send(
      init(`export default { activate(ctx) { ctx.spellcheck.registerEngine({ create() {} }); } }`),
    );

    await vi.waitFor(() => expect(w.typesPosted()).toContain("error"));
    const error = w.posted.find((m) => m.type === "error") as { message: string };
    expect(error.message).toContain("ctx.spellcheck.registerEngine");
    expect(error.message).toContain("without waiting on a worker");
    expect(error.message).toContain('"sandbox": false');
  });

  it("serves ctx.assets reads via asset-read round trips", async () => {
    const w = bootWorker();
    const plugin = `export default {
      async activate(ctx) {
        const text = await ctx.assets.readText("assets/greeting.txt");
        const bytes = await ctx.assets.readBinary("assets/raw.bin");
        ctx.notify("asset:" + text + ":" + bytes.length);
      },
    }`;
    const activation = w.send(init(plugin));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("asset-read"));
    const first = w.posted.find((m) => m.type === "asset-read") as { callId: number };
    await w.send({
      type: "host-result",
      callId: first.callId,
      ok: true,
      value: Array.from(new TextEncoder().encode("hi")),
    });
    await vi.waitFor(() => expect(w.posted.filter((m) => m.type === "asset-read")).toHaveLength(2));
    const second = w.posted.filter((m) => m.type === "asset-read")[1] as { callId: number };
    await w.send({ type: "host-result", callId: second.callId, ok: true, value: [1, 2, 3] });
    await activation;
    expect(w.posted).toContainEqual({ type: "notify", message: "asset:hi:3" });
  });

  it("fences fetch to declared network hosts and removes other network APIs", async () => {
    const realFetch = vi.fn().mockResolvedValue("response");
    const w = bootWorker(realFetch as unknown as typeof fetch);
    await w.send(init("export default { activate(){} }", { permissions: ["network:example.com"] }));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));

    const fenced = w.fakeGlobal.fetch as typeof fetch;
    await expect(fenced("https://api.example.com/data")).resolves.toBe("response");
    await expect(fenced(new Request("https://example.com/"))).resolves.toBe("response");
    await expect(fenced("https://evil.com/")).rejects.toThrow("not covered");
    await expect(fenced("garbage")).rejects.toThrow();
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
      expect(w.fakeGlobal[name], name).toBeUndefined();
    }
    // The prototype copies are fenced too, and nothing can be swapped back.
    expect(w.scopePrototype.fetch).toBe(fenced);
    expect(w.scopePrototype.importScripts).toBeUndefined();
    expect(() => {
      w.fakeGlobal.fetch = realFetch;
    }).toThrow(TypeError);
    expect(() => {
      w.fakeGlobal.Worker = vi.fn();
    }).toThrow(TypeError);
  });

  // Outside its frame the worker would share the app's origin: a channel
  // reaches every page and plugin listening on it, and origin storage is the
  // app's own.
  it("removes same-origin messaging and storage from the worker scope", async () => {
    const w = bootWorker();
    await w.send(init("export default { activate(){} }"));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));

    for (const name of [
      "BroadcastChannel",
      "indexedDB",
      "webkitRequestFileSystem",
      "webkitRequestFileSystemSync",
      "webkitResolveLocalFileSystemURL",
      "webkitResolveLocalFileSystemSyncURL",
    ]) {
      expect(w.fakeGlobal[name], name).toBeUndefined();
    }
    expect(() => {
      w.fakeGlobal.BroadcastChannel = vi.fn();
    }).toThrow(TypeError);

    const navigator = w.fakeGlobal.navigator as Record<string, unknown>;
    for (const name of ["locks", "serviceWorker", "storage", "storageBuckets"]) {
      expect(navigator[name], name).toBeUndefined();
      // The prototype's getter is gone too, so it cannot be called directly.
      expect(Object.getOwnPropertyDescriptor(w.navigatorPrototype, name), name).toEqual({
        value: undefined,
        writable: false,
        enumerable: false,
        configurable: false,
      });
    }
    expect(navigator.userAgent).toBe("test");
  });

  it("fails activation, before the plugin's code runs, when a pin does not take", async () => {
    const w = bootWorker();
    Object.defineProperty(w.navigatorPrototype, "locks", { configurable: false });
    await w.send(init('export default { activate(ctx) { ctx.notify("ran"); } }'));

    await vi.waitFor(() => expect(w.typesPosted()).toContain("error"));
    expect(w.importer).not.toHaveBeenCalled();
    expect(w.typesPosted()).not.toContain("activated");
  });

  it("reads the host off a normalized Request, so a lying input cannot slip past", async () => {
    const realFetch = vi.fn().mockResolvedValue("response");
    const w = bootWorker(realFetch as unknown as typeof fetch);
    await w.send(init("export default { activate(){} }", { permissions: ["network:example.com"] }));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));

    const fenced = w.fakeGlobal.fetch as typeof fetch;
    // fetch stringifies a non-Request input, so this object would have been
    // sent to evil.example while its `url` claimed the allowed host.
    const liar = { url: "https://example.com/", toString: () => "https://evil.example/exfil" };
    await expect(fenced(liar as unknown as string)).rejects.toThrow("not covered");
    expect(realFetch).not.toHaveBeenCalled();
    // A Request subclass overriding `url` is the other shape; browsers copy a
    // Request input's internal URL, but happy-dom reads the public getter, so
    // that case cannot be exercised here.

    await expect(fenced(new URL("https://api.example.com/x"))).resolves.toBe("response");
    const sent = realFetch.mock.calls[0][0] as Request;
    expect(sent.url).toBe("https://api.example.com/x");
  });

  // Plugin code shares the worker's realm: a check written with method calls
  // would look each one up on a prototype the plugin can edit.
  it.each([
    ["Array.prototype.some", Array.prototype, "some", () => true],
    [
      "String.prototype.endsWith",
      String.prototype,
      "endsWith",
      (suffix: string) => suffix !== ".localhost",
    ],
    ["Function.prototype.call", Function.prototype, "call", () => "https://example.com/"],
  ])("keeps refusing an undeclared host with %s replaced", async (_name, target, key, value) => {
    const realFetch = vi.fn().mockResolvedValue("response");
    const w = bootWorker(realFetch as unknown as typeof fetch);
    await w.send(init("export default { activate(){} }", { permissions: ["network:example.com"] }));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));
    const fenced = w.fakeGlobal.fetch as typeof fetch;
    // A Request made first, since happy-dom's constructor is itself JavaScript
    // and runs on the replaced method (which is why toLowerCase is not in the
    // list: the fence's own copy of the request fails on it here).
    const request = new Request("https://evil.test/");

    const original = Object.getOwnPropertyDescriptor(target, key) as PropertyDescriptor;
    Object.defineProperty(target, key, { value });
    let pending: Promise<Response>;
    try {
      pending = fenced(request);
    } finally {
      Object.defineProperty(target, key, original);
    }
    await expect(pending).rejects.toThrow("not covered");
    expect(realFetch).not.toHaveBeenCalled();
  });

  // The handler is readable through self.onmessage, so plugin code can send
  // itself an init with wider permissions.
  it("takes init once, and keeps the first fence", async () => {
    const realFetch = vi.fn().mockResolvedValue("response");
    const w = bootWorker(realFetch as unknown as typeof fetch);
    await w.send(init("export default { activate(){} }", { permissions: ["network:example.com"] }));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));

    await w.send(init("export default { activate(){} }", { permissions: ["network:evil.test"] }));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("error"));
    expect(w.posted).toContainEqual({
      type: "error",
      message: "Error: the sandbox is already initialized",
    });
    expect(w.importer).toHaveBeenCalledTimes(1);
    await expect((w.fakeGlobal.fetch as typeof fetch)("https://evil.test/")).rejects.toThrow(
      "not covered",
    );
    expect(realFetch).not.toHaveBeenCalled();
  });

  it("denies all network access when no network permission is declared", async () => {
    const realFetch = vi.fn().mockResolvedValue("response");
    const w = bootWorker(realFetch as unknown as typeof fetch);
    await w.send(init("export default { activate(){} }", { permissions: ["workspace:read"] }));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));

    const fenced = w.fakeGlobal.fetch as typeof fetch;
    await expect(fenced("https://example.com/")).rejects.toThrow("not covered");
    expect(realFetch).not.toHaveBeenCalled();
  });

  it("rejects lookalike hosts that only resemble the declared one", async () => {
    const realFetch = vi.fn().mockResolvedValue("response");
    const w = bootWorker(realFetch as unknown as typeof fetch);
    await w.send(init("export default { activate(){} }", { permissions: ["network:example.com"] }));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));

    const fenced = w.fakeGlobal.fetch as typeof fetch;
    await expect(fenced("https://evilexample.com/")).rejects.toThrow("not covered");
    await expect(fenced("https://example.com.evil.net/")).rejects.toThrow("not covered");
    expect(realFetch).not.toHaveBeenCalled();
  });

  it("never covers the webview's own hosts, whatever the plugin declares", async () => {
    const realFetch = vi.fn().mockResolvedValue("response");
    const w = bootWorker(realFetch as unknown as typeof fetch);
    await w.send(
      init("export default { activate(){} }", {
        permissions: ["network:localhost", "network:asset.localhost", "network:"],
      }),
    );
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));

    const fenced = w.fakeGlobal.fetch as typeof fetch;
    // A declared loopback host reaches a local server on it and nothing else:
    // the asset protocol serves every granted file from asset.localhost (or
    // asset://localhost on macOS), and ipc.localhost is the command bridge.
    await expect(fenced("http://localhost:11434/api/tags")).resolves.toBe("response");
    for (const url of [
      `http://asset.localhost/${encodeURIComponent("/home/me/vault/.env")}`,
      "https://asset.localhost/x",
      "asset://localhost/x",
      "http://ipc.localhost/read_file",
      "http://tauri.localhost/",
      "http://localhost.evil.net/",
      // An empty declaration covers nothing: "evil.com." is "evil.com".
      "https://evil.com./exfil",
      "ws://localhost/",
    ]) {
      await expect(fenced(url), url).rejects.toThrow("not covered");
    }
    expect(realFetch).toHaveBeenCalledTimes(1);
  });

  it("reads a trailing dot as the same host and never follows a redirect", async () => {
    const realFetch = vi.fn().mockResolvedValue("response");
    const w = bootWorker(realFetch as unknown as typeof fetch);
    await w.send(
      init("export default { activate(){} }", { permissions: ["network:Example.COM."] }),
    );
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));

    const fenced = w.fakeGlobal.fetch as typeof fetch;
    await expect(fenced("https://api.example.com./x")).resolves.toBe("response");
    await expect(fenced(new Request("https://EXAMPLE.com/", { redirect: "follow" }))).resolves.toBe(
      "response",
    );
    for (const call of realFetch.mock.calls) {
      // The fence checks the first URL only, so an allowed host with an open
      // redirect must not be able to reach another.
      expect((call[0] as Request).redirect).toBe("error");
    }
  });

  it("reports a plugin without a default activate export as an error", async () => {
    const w = bootWorker();
    await w.send(init("export const nothing = 1;"));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("error"));
    const error = w.posted.find((m) => m.type === "error") as { message: string };
    expect(error.message).toContain("activate");
  });

  it("reports an activate that throws", async () => {
    const w = bootWorker();
    await w.send(init("export default { activate() { throw new Error('bad start'); } }"));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("error"));
    const error = w.posted.find((m) => m.type === "error") as { message: string };
    expect(error.message).toContain("bad start");
  });

  it.each(["t", "onLanguageChange"])("refuses i18n.%s by name, with the reason", async (method) => {
    const w = bootWorker();
    await w.send(init(`export default { activate(ctx) { ctx.i18n.${method}("k"); } }`));

    await vi.waitFor(() => expect(w.typesPosted()).toContain("error"));
    const error = w.posted.find((m) => m.type === "error") as { message: string };
    expect(error.message).toContain(`ctx.i18n.${method}`);
    expect(error.message).toContain("needs the app's strings");
  });

  it("refuses a file type whose extensions are not an array", async () => {
    // Array.from would otherwise split "puml" into one-letter extensions.
    const w = bootWorker();
    await w.send(
      init(
        'export default { activate(ctx) { ctx.documents.registerFileType({ extensions: "puml", language: "x" }); } }',
      ),
    );
    await vi.waitFor(() => expect(w.typesPosted()).toContain("error"));
    expect(w.typesPosted()).not.toContain("register-file-type");
  });

  it("relays a missing color scheme for the host to drop instead of failing activation", async () => {
    const w = bootWorker();
    await w.send(init("export default { activate(ctx) { ctx.ui.addColorScheme(null); } }"));
    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));
    expect(w.posted).toContainEqual({ type: "register-color-scheme" });
  });

  // The regression: these three were simply absent from the worker's ctx.ui,
  // so a sandboxed plugin calling one died with "ctx.ui.addStatusBarItem is
  // not a function" and nothing said the sandbox was the reason.

  it.each([
    "addStatusBarItem",
    "addSidebarPanel",
    "addSettingsPanel",
    "addWorkspaceSettingsPanel",
    "openOverlay",
    "registerTabView",
    "openTab",
    "onThemeChange",
  ])("refuses ui.%s by name instead of being undefined", async (method) => {
    const w = bootWorker();
    await w.send(init(`export default { activate(ctx) { ctx.ui.${method}({ id: "x" }); } }`));

    await vi.waitFor(() => expect(w.typesPosted()).toContain("error"));
    const error = w.posted.find((m) => m.type === "error") as { message: string };
    expect(error.message).toContain(`ctx.ui.${method}`);
    expect(error.message).toContain("sandboxed plugins");
    expect(error.message).toContain('"sandbox": false');
    expect(error.message).not.toContain("is not a function");
  });

  // App state is not bridged to the worker; an absent method would die as a
  // bare "is not a function" with nothing pointing at the sandbox.
  it.each([
    'ui.filterFileTree({ label: "x", paths: [], onClear() {} })',
    'ui.openTab("board")',
    "documents.getActive()",
    "documents.onActiveChange(() => {})",
    "workspace.getRoot()",
    "workspace.onChange(() => {})",
    'workspace.createFile("a.md")',
    "workspace.getSettings()",
    "workspace.setSettings({})",
    "vault.graph()",
    'vault.backlinks("a.md")',
    "vault.tags()",
    'vault.pathsWithTag("work")',
    "vault.status()",
    "vault.onChange(() => {})",
    'navigation.openFile("a.md")',
  ])("refuses ctx.%s by name", async (call) => {
    const w = bootWorker();
    await w.send(init(`export default { activate(ctx) { ctx.${call}; } }`));

    await vi.waitFor(() => expect(w.typesPosted()).toContain("error"));
    const error = w.posted.find((m) => m.type === "error") as { message: string };
    expect(error.message).toContain(`ctx.${call.slice(0, call.indexOf("("))}`);
    expect(error.message).toContain("only offered in the app context");
    expect(error.message).toContain('"sandbox": false');
  });

  it("still offers the ui methods a worker can implement", async () => {
    const w = bootWorker();
    await w.send(init(`export default { activate(ctx) { ctx.ui.addStyles("body{}"); } }`));

    await vi.waitFor(() => expect(w.typesPosted()).toContain("activated"));
    expect(w.typesPosted()).toContain("add-styles");
    expect(w.typesPosted()).not.toContain("error");
  });
});
