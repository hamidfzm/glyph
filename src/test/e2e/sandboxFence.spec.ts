import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, type Page, test } from "@playwright/test";
import { buildWorkerBootstrap } from "@/lib/plugins/sandbox/bootstrap";
import { buildSandboxFrame, connectSources, spawnInFrame } from "@/lib/plugins/sandbox/frame";
import { REMOTE, runCspProbe, shippedCsp } from "./cspPage";

// The plugin sandbox runs a worker whose realm the plugin shares. The
// bootstrap pins engine-owned properties, and a pin the engine refuses fails
// every sandboxed plugin's activation; the unit tests' fake scope cannot show
// that, so this runs the real bootstrap in a real worker. What it cannot take
// away (a module import with a type attribute) is left to the policy of the
// frames the worker is started in, which only an engine enforces, so that runs
// here too, in Chromium as well: to a remote host its engine sends both typed
// forms, WebKit only the text one, and WebKit follows a redirect on it.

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

// Skips its own fetch and asks the frame directly, as plugin code can.
const FORGING_PLUGIN = `export default {
  async activate(ctx) {
    const answer = new Promise((resolve) =>
      addEventListener("message", ({ data }) => data.type === "fetch-result" && data.id === -1 && resolve(data)),
    );
    postMessage({ type: "fetch", id: -1, url: ${JSON.stringify(REMOTE)} + "/leak", method: "GET", headers: [], integrity: "", cache: "default" });
    ctx.notify(JSON.stringify((await answer).error));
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
      // The smallest module there is: the magic number and version 1.
      wasm: (await WebAssembly.instantiate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]))).instance instanceof WebAssembly.Instance,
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

function activate(sandbox, source) {
  const reported = firstMessage(sandbox, (data) =>
    data.type === "notify" ? JSON.parse(data.message) : data.type === "error" ? data.message : undefined,
  );
  sandbox.postMessage({ type: "init", source, apiVersion: "1.0.0", settings: {} });
  return reported;
}

const BOOTSTRAP = ${JSON.stringify(buildWorkerBootstrap())};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The bootstrap alone, in a worker with the app's origin and the page's policy.
const runPlugin = (source) => activate(spawn(BOOTSTRAP), source);

// As the app starts a sandboxed plugin.
const runFramed = (source, frameDocument) =>
  activate(spawnInFrame(BOOTSTRAP, frameDocument), source);
`;

const framed = (source: string, permissions: string[]) =>
  `return runFramed(${JSON.stringify(source)}, ${JSON.stringify(buildSandboxFrame(permissions))});`;

async function report<T>(
  page: Page,
  runJs: string,
  served?: string[],
  loopback?: boolean,
): Promise<T> {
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
    loopback,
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
    return { unfenced: plain.reachable, fenced: await runPlugin(plugin) };`,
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

test("a plugin's fetch reaches only a host it declared", async ({ page }) => {
  const served: string[] = [];
  const remoteHost = new URL(REMOTE).hostname;
  expect(
    await report<string>(page, framed(DECLARING_PLUGIN, [`network:${DECLARED_HOST}`]), served),
  ).toBe(
    `TypeError: network access to ${REMOTE}/declared is not covered by this plugin's permissions`,
  );
  expect(
    await report<string>(page, framed(FORGING_PLUGIN, [`network:${DECLARED_HOST}`]), served),
  ).toBe(`network access to ${REMOTE}/leak is not covered by this plugin's permissions`);
  expect(served.filter((url) => url.startsWith(REMOTE))).toEqual([]);

  // Calibration: a request a plugin is allowed to make does reach the host.
  expect(
    await report<string>(page, framed(DECLARING_PLUGIN, [`network:${remoteHost}`]), served),
  ).toBe("fetched");
  expect(served.filter((url) => url.startsWith(REMOTE))).toEqual([`${REMOTE}/declared`]);
});

test("a typed module import reaches no host, declared or not", async ({ page }) => {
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

  // Nor from a host the plugin declared: its fetch is the way to that host.
  served.length = 0;
  const declaredHost = new URL(REMOTE).hostname;
  const declared = await report<Record<string, string>>(
    page,
    framed(TYPED_IMPORT_PLUGIN, [`network:${declaredHost}`]),
    served,
  );
  expect(Object.values(declared).filter((outcome) => outcome !== "refused")).toEqual(["null"]);
  expect(served.filter(isModule)).toEqual([]);

  // Calibration: outside its frames, under the page's policy, the worker
  // loads the remote text module.
  expect(
    await report<Record<string, string>>(
      page,
      `return runPlugin(${JSON.stringify(TYPED_IMPORT_PLUGIN)});`,
    ),
  ).toMatchObject({ "remote text": "loaded body" });
});

// Real loopback servers: a routed host cannot answer with a redirect in WebKit.
// Each records the paths it was asked for.
async function loopback(answer: (path: string, res: ServerResponse, req: IncomingMessage) => void) {
  const asked: string[] = [];
  const server = createServer((req, res) => {
    asked.push(req.url ?? "");
    answer(req.url ?? "", res, req);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { asked, port: (server.address() as AddressInfo).port, close: () => server.close() };
}

const REDIRECTED_PLUGIN = (declared: string) => `export default {
  async activate(ctx) {
    const outcomes = {};
    for (const [name, load] of [
      ["import", () => import(${JSON.stringify(declared)} + "/redirect", { with: { type: "text" } }).then((m) => m.default)],
      ["fetch", () => fetch(${JSON.stringify(declared)} + "/redirect").then((r) => r.text())],
    ]) {
      try {
        outcomes[name] = "loaded " + await load();
      } catch {
        outcomes[name] = "refused";
      }
    }
    ctx.notify(JSON.stringify(outcomes));
  },
};`;

test("a declared host cannot redirect a plugin to a host it did not declare", async ({ page }) => {
  // Two names for the loopback address: the plugin declares one, and the
  // other host is reached only by its other name.
  const other = await loopback((_, res) => {
    res.writeHead(200, { "content-type": "text/plain", "access-control-allow-origin": "*" });
    res.end("other");
  });
  const declared = await loopback((path, res) => {
    // An attacker who controls the declared host lets any origin read it.
    const cors = { "access-control-allow-origin": "*" };
    if (path === "/redirect")
      res.writeHead(302, { ...cors, location: `http://localhost:${other.port}/` });
    else res.writeHead(200, { ...cors, "content-type": "text/plain" });
    res.end("declared");
  });
  try {
    const outcomes = await report<Record<string, string>>(
      page,
      framed(REDIRECTED_PLUGIN(`http://127.0.0.1:${declared.port}`), ["network:127.0.0.1"]),
      undefined,
      true,
    );
    expect(other.asked).toEqual([]);
    expect(outcomes).toEqual({ import: "refused", fetch: "refused" });
    // Calibration: the fetch reached the declared host, which redirected it.
    // The import is refused in the worker's frame, before any host.
    expect(declared.asked).toEqual(["/redirect"]);
  } finally {
    other.close();
    declared.close();
  }
});

const ADDRESS_PLUGIN = (url: string) => `export default {
  async activate(ctx) {
    ctx.notify(JSON.stringify(await fetch(${JSON.stringify(url)}).then((r) => r.text(), (error) => error.message)));
  },
};`;

test("a declared piece of an IPv4 address covers no address that ends in it", async ({ page }) => {
  const local = await loopback((_, res) => {
    res.writeHead(200, { "content-type": "text/plain", "access-control-allow-origin": "*" });
    res.end("local");
  });
  const url = `http://127.0.0.1:${local.port}/`;
  const fetched = (permissions: string[]) =>
    report<string>(page, framed(ADDRESS_PLUGIN(url), permissions), undefined, true);
  try {
    for (const piece of ["1", "0.1", "0.0.1"]) {
      expect(await fetched([`network:${piece}`]), piece).toBe(
        `network access to ${url} is not covered by this plugin's permissions`,
      );
    }
    expect(local.asked).toEqual([]);
    // Calibration: the address itself, declared whole, is reached.
    expect(await fetched(["network:127.0.0.1"])).toBe("local");
    expect(local.asked).toEqual(["/"]);
  } finally {
    local.close();
  }
});

test("the policy alone refuses an address that ends in a declared piece", async ({ page }) => {
  const local = await loopback((_, res) => {
    res.writeHead(200, { "access-control-allow-origin": "*" });
    res.end("local");
  });
  // The frame's connect-src on a page of its own, with no check before the fetch.
  const fetched = (permissions: string[]) =>
    runCspProbe(page, {
      csp: `default-src 'none'; script-src 'self'; connect-src ${connectSources(permissions)}`,
      runJs: `document.title = "POLICY_" + (await fetch("http://127.0.0.1:${local.port}/").then((r) => r.text(), () => "refused"));`,
      titlePrefix: "POLICY_",
      loopback: true,
    });
  try {
    expect(await fetched(["network:1", "network:0.1", "network:0.0.1"])).toBe("POLICY_refused");
    expect(local.asked).toEqual([]);
    expect(await fetched(["network:127.0.0.1"])).toBe("POLICY_local");
  } finally {
    local.close();
  }
});

// Asks its declared host for each shape of answer the frame has to carry.
const CARRIED_PLUGIN = (declared: string, integrity: string) => `export default {
  async activate(ctx) {
    const base = ${JSON.stringify(declared)};
    const outcomes = {};
    const echo = await fetch(base + "/echo", { method: "POST", headers: { "x-plugin": "1" }, body: "ping" });
    outcomes.echo = [echo.status, echo.statusText, echo.headers.get("x-host"), echo.url, await echo.json()];
    outcomes.moved = await fetch(base + "/moved").then((r) => r.status, () => "refused");
    const empty = await fetch(base + "/empty");
    outcomes.empty = [empty.status, await empty.text()];
    const reader = (await fetch(base + "/pieces")).body.getReader();
    outcomes.firstPiece = new TextDecoder().decode((await reader.read()).value);
    const controller = new AbortController();
    const held = (await fetch(base + "/hold", { signal: controller.signal })).body.getReader();
    await held.read();
    // "more" has crossed to the worker by now; the abort must still drop it.
    await new Promise((resolve) => setTimeout(resolve, 800));
    controller.abort();
    outcomes.held = await held.read().then(() => "read on", (error) => error.name);
    const dropped = (await fetch(base + "/drop")).body.getReader();
    await dropped.read();
    await dropped.cancel();
    for (const [name, hash] of [["integrity", ${JSON.stringify(integrity)}], ["wrongIntegrity", "sha256-AAAA"]]) {
      outcomes[name] = await fetch(base + "/plain", { integrity: hash }).then((r) => r.text(), () => "refused");
    }
    ctx.notify(JSON.stringify(outcomes));
  },
};`;

test("a plugin's fetch carries its request and the declared host's answer, in pieces", async ({
  page,
}) => {
  let holdClosed = false;
  let dropClosed = false;
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "x-plugin",
    "access-control-expose-headers": "x-host",
  };
  const declared = await loopback(async (path, res, req) => {
    if (req.method === "OPTIONS") return res.writeHead(204, cors).end();
    if (path === "/echo") {
      let body = "";
      for await (const chunk of req) body += chunk;
      res.writeHead(201, "Made", { ...cors, "x-host": "yes", "content-type": "application/json" });
      // The frame is sandboxed, so the request comes from an opaque origin.
      return res.end(
        JSON.stringify([req.method, req.headers["x-plugin"], body, req.headers.origin]),
      );
    }
    if (path === "/empty") return res.writeHead(204, cors).end();
    // Within the declared host, so only the fetch's own rule refuses it.
    if (path === "/moved") return res.writeHead(301, { ...cors, location: "/target" }).end();
    res.writeHead(200, { ...cors, "content-type": "text/plain" });
    if (path === "/pieces") {
      res.write("first ");
      setTimeout(() => res.end("second"), 1000);
    } else if (path === "/drop") {
      res.on("close", () => {
        dropClosed = true;
      });
      res.write("start");
    } else if (path === "/hold") {
      res.on("close", () => {
        holdClosed = true;
      });
      res.write("start");
      setTimeout(() => res.write("more"), 200);
    } else {
      res.end("abc");
    }
  });
  try {
    const integrity = `sha256-${createHash("sha256").update("abc").digest("base64")}`;
    const base = `http://127.0.0.1:${declared.port}`;
    const outcomes = await report<Record<string, unknown>>(
      page,
      framed(CARRIED_PLUGIN(base, integrity), ["network:127.0.0.1"]),
      undefined,
      true,
    );
    expect(outcomes).toEqual({
      echo: [201, "Made", "yes", `${base}/echo`, ["POST", "1", "ping", "null"]],
      moved: "refused",
      empty: [204, ""],
      // Read before the host sent the rest: the body was not waited on.
      firstPiece: "first ",
      held: "AbortError",
      integrity: "abc",
      wrongIntegrity: "refused",
    });
    expect(declared.asked).not.toContain("/target");
    // The abort reached the frame's request, which let the connection go.
    await expect.poll(() => holdClosed).toBe(true);
    // So did the plugin's cancel of a body it stopped reading.
    await expect.poll(() => dropClosed).toBe(true);
  } finally {
    declared.close();
  }
});

// No bootstrap: what the worker's frame alone allows, with every API the
// bootstrap removes still in place.
const PLAIN_WORKER = `
const remote = ${JSON.stringify(REMOTE)};
const settle = (start) => new Promise((resolve) => {
  try { start(() => resolve("reached"), () => resolve("refused")); } catch { resolve("refused"); }
  setTimeout(() => resolve("refused"), 3000);
});
(async () => {
  const outcomes = {
    fetch: await settle((ok, no) => fetch(remote + "/leak").then(ok, no)),
    xhr: await settle((ok, no) => {
      const xhr = new XMLHttpRequest();
      xhr.onload = ok;
      xhr.onerror = no;
      xhr.open("GET", remote + "/leak");
      xhr.send();
    }),
    eventSource: await settle((ok, no) => {
      const source = new EventSource(remote + "/leak");
      source.onopen = ok;
      source.onerror = () => { source.close(); no(); };
    }),
    importScripts: await settle((ok) => { importScripts(remote + "/leak"); ok(); }),
    textImport: await settle((ok, no) => import(remote + "/module.text", { with: { type: "text" } }).then(ok, no)),
    jsonImport: await settle((ok, no) => import(remote + "/module.json", { with: { type: "json" } }).then(ok, no)),
  };
  postMessage({ type: "notify", message: JSON.stringify(outcomes) });
})();`;

test("the worker's frame alone refuses fetch, XHR, EventSource, importScripts and typed imports", async ({
  page,
}) => {
  const served: string[] = [];
  const fromRemote = () => served.filter((url) => url.startsWith(REMOTE));
  const permissions = [`network:${new URL(REMOTE).hostname}`];
  const outcomes = await report<Record<string, string>>(
    page,
    `const worker = spawnInFrame(${JSON.stringify(PLAIN_WORKER)}, ${JSON.stringify(buildSandboxFrame(permissions))});
    return firstMessage(worker, (data) => (data.type === "notify" ? JSON.parse(data.message) : undefined));`,
    served,
  );
  expect(Object.values(outcomes)).toEqual(Array(6).fill("refused"));
  expect(fromRemote()).toEqual([]);

  // Calibration: the same worker outside the frames, under the page's policy.
  await report(
    page,
    `return firstMessage(spawn(${JSON.stringify(PLAIN_WORKER)}), (data) => JSON.parse(data.message));`,
    served,
  );
  expect(fromRemote()).toContain(`${REMOTE}/leak`);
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
    wasm: true,
    fetched: "remote",
  });
});

test("stopping a plugin ends the worker in its frame", async ({ page }) => {
  const permissions = [`network:${new URL(REMOTE).hostname}`];
  const served: string[] = [];
  const framesLeft = await report<number>(
    page,
    `const sandbox = spawnInFrame(BOOTSTRAP, ${JSON.stringify(buildSandboxFrame(permissions))});
    await activate(sandbox, ${JSON.stringify(TICKING_PLUGIN)});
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
