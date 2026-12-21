// Source text of the sandbox worker. It runs with no DOM and no Tauri invoke;
// everything reaches the host through the protocol messages, and network
// access is fenced to the plugin's declared `network:<host>` permissions by
// replacing the worker's own fetch. Every other way to reach the network or a
// fresh, unfenced scope (XHR, WebSocket, WebSocketStream, EventSource,
// WebTransport, nested workers, importScripts) is removed outright.
//
// import() is syntax and cannot be removed. The page CSP refuses a remote
// JavaScript module, but an import with a type attribute ("json", "text") is
// held to connect-src, which the page leaves open. So the worker is started
// inside a sandboxed frame whose own policy names the declared hosts alone
// (frame.ts), and the engine refuses what this source cannot.
//
// That frame also gives the worker an origin of its own. What the app's
// origin shares between its pages and workers (BroadcastChannel, Web Locks,
// IndexedDB and the other origin storage, service worker registration) is
// removed here as well, so that wall does not rest on the frame alone.
//
// The plugin's code runs in the same realm as this source and can replace any
// global or prototype method. So the source is one function scope, which
// keeps its functions and state off the global, and what the fence's check
// calls once that code is loaded was captured before it. The message handler
// stays reachable (self.onmessage), so init is taken once.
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

// Captured before any plugin code is loaded, and called as plain functions:
// a method call would look the method up on a prototype the plugin can edit.
const apply = Reflect.apply;
const uncurry = (fn) => (target, ...args) => apply(fn, target, args);
const startsWith = uncurry(String.prototype.startsWith);
const endsWith = uncurry(String.prototype.endsWith);
const slice = uncurry(String.prototype.slice);
const toLowerCase = uncurry(String.prototype.toLowerCase);

// The brand-checked getter \`name\` of a platform class, looked up along the
// prototype chain (a wrapped class keeps it on its parent).
function getterOf(RealClass, name) {
  for (let proto = RealClass.prototype; proto; proto = Object.getPrototypeOf(proto)) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, name);
    if (descriptor && descriptor.get) return uncurry(descriptor.get);
  }
  throw new Error("could not fence fetch: " + name + " getter not found");
}

// A trailing dot names the same host; without this, "evil.com." would match
// an empty declaration and slip past a declared "evil.com" check alike.
function hostName(name) {
  const lower = toLowerCase(name);
  return endsWith(lower, ".") ? slice(lower, 0, -1) : lower;
}

// Network fence: http or https to the exact declared host or a subdomain of
// it. The webview's own hosts are never covered, whatever is declared: the
// asset protocol serves every granted file from asset.localhost (http) or
// asset://localhost, and ipc.localhost is the command bridge, so a plugin
// declaring "network:localhost" for a local server reaches that server alone.
function networkCheck(permissions) {
  const RealURL = URL;
  const protocolOf = getterOf(RealURL, "protocol");
  const hostnameOf = getterOf(RealURL, "hostname");
  const declared = [];
  for (const permission of permissions) {
    if (!startsWith(permission, "network:")) continue;
    const host = hostName(slice(permission, "network:".length));
    if (host) declared.push(host);
  }
  return (url) => {
    let parsed;
    try { parsed = new RealURL(url); } catch { return false; }
    const protocol = protocolOf(parsed);
    if (protocol !== "https:" && protocol !== "http:") return false;
    const host = hostName(hostnameOf(parsed));
    if (endsWith(host, ".localhost")) return false;
    // By index: for-of would ask Array.prototype for its iterator.
    for (let i = 0; i < declared.length; i++) {
      if (host === declared[i] || endsWith(host, "." + declared[i])) return true;
    }
    return false;
  };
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

function installNetworkFence(permissions) {
  const realFetch = globalThis.fetch.bind(globalThis);
  // The host is read off a normalized Request through the brand-checked
  // getter: fetch stringifies a non-Request input, so an object whose \`url\`
  // and \`toString\` disagree would otherwise pass the check with one host and
  // be sent to another.
  const RealRequest = Request;
  const requestUrl = getterOf(RealRequest, "url");
  const isAllowed = networkCheck(permissions);
  lockGlobal("fetch", (input, init) => {
    let request;
    try {
      // The check sees the first URL only, so a redirect is never followed:
      // an allowed host that redirects would otherwise reach any other.
      request = new RealRequest(input, { ...init, redirect: "error" });
    } catch (err) {
      return Promise.reject(err);
    }
    const url = requestUrl(request);
    if (!isAllowed(url)) {
      return Promise.reject(
        new Error("network access to " + url + " is not covered by this plugin's permissions"),
      );
    }
    return realFetch(request);
  });
  // A nested worker would start with an unfenced fetch of its own; the rest
  // reach the network without going through fetch at all (Cache.add fetches).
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
      getActive: sandboxUnavailable("documents.getActive", APP_CONTEXT_ONLY),
      onActiveChange: sandboxUnavailable("documents.onActiveChange", APP_CONTEXT_ONLY),
      // Document content reaches a sandboxed plugin only through an export
      // the user runs; no permission covers reading it at will.
      getRenderedHtml: sandboxUnavailable(
        "documents.getRenderedHtml",
        "it reads the open document without the user running an export",
      ),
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
      installNetworkFence(msg.permissions);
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
