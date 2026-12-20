import { expect, type Page, test } from "@playwright/test";
import { buildWorkerBootstrap } from "@/lib/plugins/sandbox/bootstrap";
import { REMOTE, runCspProbe, shippedCsp } from "./cspPage";

// The plugin sandbox fences a worker whose realm the plugin shares. It pins
// engine-owned properties, and a pin the engine refuses fails every sandboxed
// plugin's activation; its check must hold while plugin code replaces globals
// and prototype methods. The unit tests' fake scope shows neither (there the
// bootstrap's functions are locals), so this runs the real bootstrap in a
// real worker.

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

const REACHABLE_PLUGIN = `${REACHABLE}
export default { activate(ctx) { ctx.notify(JSON.stringify(reachable())); } };`;

const DECLARED_HOST = "glyph-declared.test";

// Each entry replaces something the fence's check could look up when fetch is
// called, so that the remote host reads as the declared one. The replacement
// is undone once fetch has returned: the check runs before it does.
const TAMPERING_PLUGIN = `
const declared = ${JSON.stringify(DECLARED_HOST)};
const forgedUrl = "https://" + declared + "/";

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
      value: function* () { yield "network:" + new URL(${JSON.stringify(REMOTE)}).hostname; },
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
    replace(Function.prototype, "call", { value: () => forgedUrl }),
  ],
  "Reflect.apply": () => [replace(Reflect, "apply", { value: () => forgedUrl })],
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
    worker.onerror = (event) => resolve("worker error: " + event.message);
  });
}

function runPlugin(source, permissions) {
  const sandbox = spawn(${JSON.stringify(buildWorkerBootstrap())});
  const reported = firstMessage(sandbox, (data) =>
    data.type === "notify" ? JSON.parse(data.message) : data.type === "error" ? data.message : undefined,
  );
  sandbox.postMessage({ type: "init", source, apiVersion: "1.0.0", permissions, settings: {} });
  return reported;
}
`;

async function report<T>(page: Page, runJs: string): Promise<T> {
  const title = await runCspProbe(page, {
    csp: shippedCsp,
    runJs: `${PAGE_HELPERS}\ndocument.title = "FENCE_" + JSON.stringify(await (async () => {${runJs}})());`,
    titlePrefix: "FENCE_",
    files: { "/leak": READABLE, "/declared": READABLE },
    // Web Locks, storage and service workers exist in a secure context only.
    origin: "http://localhost",
  });
  return JSON.parse(title.slice("FENCE_".length));
}

test("a sandboxed plugin's worker has no same-origin channel, lock or storage", async ({
  page,
}) => {
  const { unfenced, fenced } = await report<{ unfenced: string[]; fenced: string[] | string }>(
    page,
    `const plain = spawn(${JSON.stringify(`${REACHABLE}\npostMessage(reachable());`)});
    const unfenced = await firstMessage(plain, (data) => data);
    return { unfenced, fenced: await runPlugin(${JSON.stringify(REACHABLE_PLUGIN)}, []) };`,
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
  expect(fenced).toEqual([]);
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
