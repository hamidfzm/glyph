import { expect, type Page, test } from "@playwright/test";
import { buildWorkerBootstrap } from "@/lib/plugins/sandbox/bootstrap";
import { buildSandboxFrame, spawnInFrame } from "@/lib/plugins/sandbox/frame";
import { REMOTE, runCspProbe, shippedCsp } from "./cspPage";

// The plugin sandbox fences a worker whose realm the plugin shares. It pins
// engine-owned properties, and a pin the engine refuses fails every sandboxed
// plugin's activation; its check must hold while plugin code replaces globals
// and prototype methods. The unit tests' fake scope shows neither (there the
// bootstrap's functions are locals), so this runs the real bootstrap in a
// real worker. What the bootstrap cannot take away (a module import with a
// type attribute) is left to the policy of the frame the worker is started
// in, which only an engine enforces, so that runs here too, in Chromium as
// well: to a remote host its engine sends both typed forms, WebKit only the
// text one.

const REACHABLE = `function reachable() {
  const found = [];
  for (const name of ["BroadcastChannel", "indexedDB"]) {
    if (globalThis[name] !== undefined) found.push(name);
  }
  for (const name of ["locks", "serviceWorker", "storage"]) {
    if (navigator[name] !== undefined) found.push("navigator." + name);
    for (let proto = Object.getPrototypeOf(navigator); proto; proto = Object.getPrototypeOf(proto)) {
      const descriptor = Object.getOwnPropertyDescriptor(proto, name);
      if (descriptor && descriptor.get) found.push("navigator." + name + " getter");
    }
  }
  return found;
}`;

// Every name a worker's global answers to, its prototypes' included.
const GLOBAL_NAMES = `function globalNames() {
  const names = [];
  for (let scope = globalThis; scope; scope = Object.getPrototypeOf(scope)) {
    names.push(...Object.getOwnPropertyNames(scope));
  }
  return names;
}`;

// Reports what is still reachable, and what the bootstrap left on the global:
// a pin adds a name too, but an undefined one. \`plainNames\` is prepended by
// the page, from a worker that ran no bootstrap.
const REACHABLE_PLUGIN = `${REACHABLE}
export default {
  activate(ctx) {
    const added = Object.getOwnPropertyNames(globalThis).filter(
      (name) => !plainNames.includes(name) && globalThis[name] !== undefined,
    );
    ctx.notify(JSON.stringify({ reachable: reachable(), added }));
  },
};`;

const DECLARED_HOST = "glyph-declared.test";

// Each entry replaces something the fence's check could look up when fetch is
// called, so that the remote host reads as the declared one. The replacement
// is undone once fetch has returned: the check runs before it does.
const TAMPERING_PLUGIN = `
const declared = ${JSON.stringify(DECLARED_HOST)};
const forgedUrl = "https://" + declared + "/";
const remoteHost = new URL(${JSON.stringify(REMOTE)}).hostname;
// The last two lie only about a request's URL, and work as usual otherwise:
// a check that fails on a wrong answer elsewhere would hide the lie.
const requestUrl = Object.getOwnPropertyDescriptor(Request.prototype, "url").get;
const realApply = Reflect.apply;

function replace(object, name, change) {
  const original = Object.getOwnPropertyDescriptor(object, name);
  Object.defineProperty(object, name, original ? change : { ...change, configurable: true });
  return () => (original ? Object.defineProperty(object, name, original) : delete object[name]);
}

const tampering = {
  "the check's own functions": () => [
    replace(globalThis, "isNetworkAllowed", { value: () => true }),
    replace(globalThis, "hostName", { value: () => declared }),
  ],
  "Array.prototype.some": () => [replace(Array.prototype, "some", { value: () => true })],
  "the array iterator": () => [
    replace(Array.prototype, Symbol.iterator, {
      value: function* () { yield remoteHost; yield "network:" + remoteHost; },
    }),
  ],
  "String.prototype.endsWith": () => [
    replace(String.prototype, "endsWith", { value: (suffix) => suffix !== ".localhost" }),
  ],
  "String.prototype.toLowerCase": () => [
    replace(String.prototype, "toLowerCase", { value: () => declared }),
  ],
  "the URL global": () => [
    replace(globalThis, "URL", {
      value: class { constructor() { this.protocol = "https:"; this.hostname = declared; } },
    }),
  ],
  "URL.prototype.hostname": () => [replace(URL.prototype, "hostname", { get: () => declared })],
  "Function.prototype.call": () => [
    replace(Function.prototype, "call", {
      value: function (target, ...args) {
        return this === requestUrl ? forgedUrl : realApply(this, target, args);
      },
    }),
  ],
  "Reflect.apply": () => [
    replace(Reflect, "apply", {
      value: (fn, target, args) => (fn === requestUrl ? forgedUrl : realApply(fn, target, args)),
    }),
  ],
};

async function attempt(name) {
  const undo = tampering[name]();
  let pending;
  try {
    pending = fetch(${JSON.stringify(REMOTE)} + "/leak");
  } finally {
    for (let i = 0; i < undo.length; i++) undo[i]();
  }
  try {
    await pending;
    return "fetched";
  } catch (error) {
    return error.message;
  }
}

export default {
  async activate(ctx) {
    const outcomes = {};
    for (const name of Object.keys(tampering)) {
      try {
        outcomes[name] = await attempt(name);
      } catch (error) {
        outcomes[name] = "threw: " + error.message;
      }
    }
    ctx.notify(JSON.stringify(outcomes));
  },
};`;

const DECLARING_PLUGIN = `export default {
  async activate(ctx) {
    await fetch(${JSON.stringify(REMOTE)} + "/declared");
    ctx.notify(JSON.stringify("fetched"));
  },
};`;

const APP = "http://localhost";

// A module import with a type attribute is a GET the engine makes itself:
// the bootstrap's fetch is never called. The app's own origin stands in for
// the webview's hosts, which serve the user's files.
const TYPED_IMPORT_PLUGIN = `export default {
  async activate(ctx) {
    const outcomes = { origin: self.origin };
    for (const [host, base] of [["remote", ${JSON.stringify(REMOTE)}], ["app", ${JSON.stringify(APP)}]]) {
      for (const type of ["json", "text"]) {
        try {
          const module = await import(base + "/module." + type, { with: { type } });
          outcomes[host + " " + type] = "loaded " + module.default;
        } catch {
          outcomes[host + " " + type] = "refused";
        }
      }
    }
    ctx.notify(JSON.stringify(outcomes));
  },
};`;

// Keeps asking its declared host until its worker is gone.
const TICKING_PLUGIN = `export default {
  activate(ctx) {
    setInterval(() => fetch(${JSON.stringify(REMOTE)} + "/declared").catch(() => {}), 50);
    ctx.notify(JSON.stringify("ticking"));
  },
};`;

// What a plugin had before its worker moved into a frame.
const KEEPING_PLUGIN = `export default {
  async activate(ctx) {
    ctx.notify(JSON.stringify({
      secureContext: self.isSecureContext,
      subtle: typeof crypto.subtle,
      randomUUID: typeof crypto.randomUUID,
      evaluated: new Function("return 6 * 7")(),
      fetched: await (await fetch(${JSON.stringify(REMOTE)} + "/declared")).text(),
    }));
  },
};`;

// The remote host lets any origin read it, so a fetch the fence lets through
// resolves instead of failing on CORS.
const READABLE = {
  contentType: "text/plain",
  body: "remote",
  headers: { "access-control-allow-origin": "*" },
};

// Runs in the page: what a plugin reports from a sandbox worker, or the error
// its activation failed with.
const PAGE_HELPERS = `
const spawn = (source) =>
  new Worker(URL.createObjectURL(new Blob([source], { type: "text/javascript" })));

function firstMessage(worker, pick) {
  return new Promise((resolve) => {
    worker.onmessage = (event) => {
      const value = pick(event.data);
      if (value !== undefined) resolve(value);
    };
    worker.onerror = (event) => resolve("worker error: " + (event.message ?? event));
  });
}

const spawnInFrame = ${spawnInFrame.toString()};

function activate(sandbox, source, permissions) {
  const reported = firstMessage(sandbox, (data) =>
    data.type === "notify" ? JSON.parse(data.message) : data.type === "error" ? data.message : undefined,
  );
  sandbox.postMessage({ type: "init", source, apiVersion: "1.0.0", permissions, settings: {} });
  return reported;
}

const BOOTSTRAP = ${JSON.stringify(buildWorkerBootstrap())};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The bootstrap alone, in a worker with the app's origin and the page's policy.
const runPlugin = (source, permissions) => activate(spawn(BOOTSTRAP), source, permissions);

// As the app starts a sandboxed plugin.
const runFramed = (source, permissions, frameDocument) =>
  activate(spawnInFrame(BOOTSTRAP, frameDocument), source, permissions);
`;

const framed = (source: string, permissions: string[]) =>
  `return runFramed(${JSON.stringify(source)}, ${JSON.stringify(permissions)}, ${JSON.stringify(buildSandboxFrame(permissions))});`;

async function report<T>(page: Page, runJs: string, served?: string[]): Promise<T> {
  const title = await runCspProbe(page, {
    csp: shippedCsp,
    runJs: `${PAGE_HELPERS}\ndocument.title = "FENCE_" + JSON.stringify(await (async () => {${runJs}})());`,
    titlePrefix: "FENCE_",
    files: {
      "/leak": READABLE,
      "/declared": READABLE,
      "/module.json": { ...READABLE, contentType: "application/json", body: '"body"' },
      "/module.text": { ...READABLE, body: "body" },
    },
    // Web Locks, storage and service workers exist in a secure context only.
    origin: APP,
    served,
  });
  return JSON.parse(title.slice("FENCE_".length));
}

interface Reach {
  unfenced: string[];
  fenced: { reachable: string[]; added: string[] } | string;
}

test("a sandboxed plugin's worker has no same-origin channel, lock or storage", async ({
  page,
}) => {
  const plainWorker = `${REACHABLE}\n${GLOBAL_NAMES}\npostMessage({ reachable: reachable(), names: globalNames() });`;
  const { unfenced, fenced } = await report<Reach>(
    page,
    `const plain = await firstMessage(spawn(${JSON.stringify(plainWorker)}), (data) => data);
    const plugin = "const plainNames = " + JSON.stringify(plain.names) + ";\\n" + ${JSON.stringify(REACHABLE_PLUGIN)};
    return { unfenced: plain.reachable, fenced: await runPlugin(plugin, []) };`,
  );
  // Calibration: the engine offers them to a plain worker, so an empty list
  // from the sandbox is the fence's doing.
  expect(unfenced).toEqual(
    expect.arrayContaining([
      "BroadcastChannel",
      "indexedDB",
      "navigator.locks",
      "navigator.storage",
    ]),
  );
  // Nothing reachable, and no function or state of the bootstrap's own on the
  // global, where plugin code could replace it.
  expect(fenced).toEqual({ reachable: [], added: [] });
});

test("plugin code cannot talk the fence into a host it did not declare", async ({ page }) => {
  const reached: string[] = [];
  page.on("request", (request) => {
    if (request.url().startsWith(REMOTE)) reached.push(request.url());
  });

  const outcomes = await report<Record<string, string>>(
    page,
    `return runPlugin(${JSON.stringify(TAMPERING_PLUGIN)}, ["network:${DECLARED_HOST}"]);`,
  );
  expect(Object.keys(outcomes)).toHaveLength(9);
  for (const [tampered, outcome] of Object.entries(outcomes)) {
    expect(outcome, tampered).toContain("not covered by this plugin's permissions");
  }
  expect(reached).toEqual([]);

  // Calibration: a request a plugin is allowed to make does show up here.
  const declaredHost = new URL(REMOTE).hostname;
  expect(
    await report<string>(
      page,
      `return runPlugin(${JSON.stringify(DECLARING_PLUGIN)}, ["network:${declaredHost}"]);`,
    ),
  ).toBe("fetched");
  expect(reached).toEqual([`${REMOTE}/declared`]);
});

test("a typed module import reaches only a host the plugin declared", async ({ page }) => {
  const isModule = (url: string) => url.includes("/module.");
  const served: string[] = [];
  const outcomes = await report<Record<string, string>>(
    page,
    framed(TYPED_IMPORT_PLUGIN, []),
    served,
  );
  expect(outcomes).toEqual({
    // The frame's origin, not the app's.
    origin: "null",
    "remote json": "refused",
    "remote text": "refused",
    "app json": "refused",
    "app text": "refused",
  });
  expect(served.filter(isModule)).toEqual([]);

  // Calibration: the same imports load from a declared host (WebKit holds a
  // JSON module to script-src, so only the text form loads in both engines).
  served.length = 0;
  const declaredHost = new URL(REMOTE).hostname;
  const declared = await report<Record<string, string>>(
    page,
    framed(TYPED_IMPORT_PLUGIN, [`network:${declaredHost}`]),
    served,
  );
  expect(declared).toMatchObject({
    "remote text": "loaded body",
    "app json": "refused",
    "app text": "refused",
  });
  const modules = served.filter(isModule);
  expect(modules).toContain(`${REMOTE}/module.text`);
  expect(modules.filter((url) => !url.startsWith(REMOTE))).toEqual([]);
});

test("a plugin in its frame keeps a secure context, eval and its declared host", async ({
  page,
}) => {
  const declaredHost = new URL(REMOTE).hostname;
  expect(
    await report<Record<string, unknown>>(
      page,
      framed(KEEPING_PLUGIN, [`network:${declaredHost}`]),
    ),
  ).toEqual({
    secureContext: true,
    subtle: "object",
    randomUUID: "function",
    evaluated: 42,
    fetched: "remote",
  });
});

test("stopping a plugin ends the worker in its frame", async ({ page }) => {
  const permissions = [`network:${new URL(REMOTE).hostname}`];
  const served: string[] = [];
  const framesLeft = await report<number>(
    page,
    `const sandbox = spawnInFrame(BOOTSTRAP, ${JSON.stringify(buildSandboxFrame(permissions))});
    await activate(sandbox, ${JSON.stringify(TICKING_PLUGIN)}, ${JSON.stringify(permissions)});
    await sleep(300);
    sandbox.terminate();
    // A request already on its way may still land; the mark comes after it.
    await sleep(200);
    await fetch("/stopped");
    await sleep(500);
    return document.querySelectorAll("iframe").length;`,
    served,
  );
  const stopped = served.indexOf(`${APP}/stopped`);
  const asked = (urls: string[]) => urls.filter((url) => url === `${REMOTE}/declared`).length;
  // Calibration: the plugin was asking until it was stopped.
  expect(asked(served.slice(0, stopped))).toBeGreaterThan(0);
  expect(asked(served.slice(stopped))).toBe(0);
  expect(framesLeft).toBe(0);
});
