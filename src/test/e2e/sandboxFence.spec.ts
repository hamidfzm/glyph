import { expect, type Page, test } from "@playwright/test";
import { buildWorkerBootstrap } from "@/lib/plugins/sandbox/bootstrap";
import { runCspProbe, shippedCsp } from "./cspPage";

// The plugin sandbox removes what a blob worker shares with the app's origin
// by redefining engine-owned properties, and a pin the engine refuses fails
// every sandboxed plugin's activation. The unit tests' fake scope cannot show
// that, so this runs the real bootstrap in a real worker.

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

const PLUGIN = `${REACHABLE}
export default { activate(ctx) { ctx.notify(JSON.stringify(reachable())); } };`;

const RUN_JS = `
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

const plain = spawn(${JSON.stringify(`${REACHABLE}\npostMessage(reachable());`)});
const unfenced = await firstMessage(plain, (data) => data);

const sandbox = spawn(${JSON.stringify(buildWorkerBootstrap())});
const fenced = firstMessage(sandbox, (data) =>
  data.type === "notify" ? JSON.parse(data.message) : data.type === "error" ? data.message : undefined,
);
sandbox.postMessage({
  type: "init",
  source: ${JSON.stringify(PLUGIN)},
  apiVersion: "1.0.0",
  permissions: [],
  settings: {},
});
document.title = "FENCE_" + JSON.stringify({ unfenced, fenced: await fenced });
`;

async function probe(page: Page): Promise<{ unfenced: string[]; fenced: string[] | string }> {
  const title = await runCspProbe(page, {
    csp: shippedCsp,
    runJs: RUN_JS,
    titlePrefix: "FENCE_",
    // Web Locks, storage and service workers exist in a secure context only.
    origin: "http://localhost",
  });
  return JSON.parse(title.slice("FENCE_".length));
}

test("a sandboxed plugin's worker has no same-origin channel, lock or storage", async ({
  page,
}) => {
  const { unfenced, fenced } = await probe(page);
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
