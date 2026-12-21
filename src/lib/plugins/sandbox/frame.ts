// A sandboxed plugin's worker is started two frames deep. A module import with
// a type attribute (`import(url, { with: { type: "text" } })`, or "json") is a
// GET the engine makes itself, and import() is syntax the bootstrap cannot
// remove. WebKit follows a redirect on such an import without holding the new
// host to `connect-src`, so no policy naming the declared hosts can keep it
// from another host. The worker's frame therefore connects nowhere, and its
// fetch is carried by the frame around it, whose policy names the declared
// hosts and which refuses a redirect. Both frames are sandboxed, so neither
// has the app's origin.
import type { FetchRequest, FetchResult } from "./protocol";
import type { WorkerLike } from "./sandbox";

// The manifest parser's rule for a `network:` host (parse_permissions in
// src-tauri/src/commands/plugins/manifest.rs). Held here too because the host
// is written into a policy: anything else is left out, not escaped.
const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;

/** The hosts a plugin's permissions declare. The webview's own hosts
 * (asset.localhost, ipc.localhost, tauri.localhost) are never among them. */
export function declaredHosts(permissions: readonly string[]): string[] {
  return permissions
    .filter((permission) => permission.startsWith("network:"))
    .map((permission) => permission.slice("network:".length))
    .filter((host) => HOST.test(host) && !host.endsWith(".localhost"));
}

/** The `connect-src` sources for a plugin's permissions: `http` and `https`
 * to each declared host or a subdomain of it, on any port. */
export function connectSources(permissions: readonly string[]): string {
  const sources: string[] = [];
  for (const host of declaredHosts(permissions)) {
    sources.push(`http://${host}:*`, `https://${host}:*`);
    // The webview's own hosts are subdomains of localhost, so a declared
    // localhost is that name alone.
    if (host !== "localhost") sources.push(`http://*.${host}:*`, `https://*.${host}:*`);
  }
  return sources.join(" ") || "'none'";
}

/**
 * Does `url` name a declared host or a subdomain of it, over http or https?
 * The same rule as `connectSources`. Runs in the frame from its source text,
 * so it names nothing outside itself.
 */
export function isCovered(hosts: readonly string[], url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  const host = parsed.hostname;
  return hosts.some(
    (declared) => host === declared || (declared !== "localhost" && host.endsWith(`.${declared}`)),
  );
}

/**
 * Make the fetch a plugin asked for, if `covered` allows its URL, and send the
 * worker the response with its body as a stream. A redirect is refused: the
 * check sees the first URL only. No credentials go with it. `controllers`
 * holds each request's AbortController until its body is read, for the
 * worker's abort. Runs in the frame from its source text, so it names nothing
 * outside itself.
 */
export async function carryFetch(
  covered: (url: string) => boolean,
  request: FetchRequest,
  controllers: Map<number, AbortController>,
  reply: (message: FetchResult, transfer: Transferable[]) => void,
): Promise<void> {
  // The request is the plugin's: the check and the fetch get one string.
  const { id } = request;
  const url = String(request.url);
  if (!covered(url)) {
    const error = `network access to ${url} is not covered by this plugin's permissions`;
    return reply({ type: "fetch-result", id, ok: false, error }, []);
  }
  const controller = new AbortController();
  controllers.set(id, controller);
  try {
    const response = await fetch(url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      redirect: "error",
      credentials: "omit",
      signal: controller.signal,
    });
    // ponytail: a body the plugin cancels unread keeps its controller until
    // the frame goes; a transformer cancel hook would free it.
    const body =
      response.body?.pipeThrough(
        new TransformStream({ flush: () => void controllers.delete(id) }),
      ) ?? null;
    if (!body) controllers.delete(id);
    const result: FetchResult = {
      type: "fetch-result",
      id,
      ok: true,
      status: response.status,
      statusText: response.statusText,
      headers: [...response.headers],
      url: response.url,
      body,
    };
    try {
      reply(result, body ? [body] : []);
    } catch {
      // An engine that cannot transfer a stream gets the body whole.
      reply({ ...result, body: await new Response(body).arrayBuffer() }, []);
    }
  } catch (error) {
    controllers.delete(id);
    reply({ type: "fetch-result", id, ok: false, error: String(error) }, []);
  }
}

const policy = (connect: string) =>
  `default-src 'none'; script-src data: blob: 'unsafe-eval' 'wasm-unsafe-eval'; connect-src ${connect}`;

// The policy is in the same document as the script that starts what it holds,
// so a frame cannot start without it. The script is a `data:` one because the
// policy each frame inherits from the page allows no inline script.
const frameHtml = (connect: string, script: string) =>
  `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="${policy(connect)}"><script src="data:text/javascript;base64,${btoa(script)}"></script>`;

// Runs in the worker's frame: starts the worker from the source it is sent and
// passes messages between it and the port it is sent. The plugin's code runs
// in the worker, a realm apart from this one.
const WORKER_RELAY = `
onmessage = (event) => {
  const port = event.ports[0];
  if (event.source !== parent || !port) return;
  onmessage = null;
  port.postMessage({ type: "frame-ready" });
  const failed = (message) => port.postMessage({ type: "worker-error", message });
  try {
    // A data: URL, not a blob: one: Chromium takes a blob worker of an opaque
    // origin for an insecure context, which costs the plugin crypto.subtle.
    const worker = new Worker("data:text/javascript;charset=utf-8," + encodeURIComponent(event.data));
    worker.onmessage = (message) => port.postMessage(message.data);
    worker.onerror = (error) => failed(error.message);
    port.onmessage = ({ data }) =>
      worker.postMessage(data, data && data.body instanceof ReadableStream ? [data.body] : []);
  } catch (error) {
    failed(String(error));
  }
};
`;

// Runs in the outer frame: puts the worker's frame inside itself, carries the
// worker's fetches and passes every other message between the worker and the
// host's port.
const fetchRelay = (hosts: readonly string[]) => `
const covered = (url) => (${isCovered.toString()})(${JSON.stringify(hosts)}, url);
const carryFetch = (${carryFetch.toString()});
onmessage = (event) => {
  const port = event.ports[0];
  if (event.source !== parent || !port) return;
  onmessage = null;
  const controllers = new Map();
  const toWorker = new MessageChannel();
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.srcdoc = ${JSON.stringify(frameHtml("'none'", WORKER_RELAY))};
  toWorker.port1.onmessage = ({ data }) => {
    if (data && data.type === "fetch") {
      carryFetch(covered, data, controllers, (message, transfer) => toWorker.port1.postMessage(message, transfer));
    } else if (data && data.type === "fetch-abort") {
      controllers.get(data.id)?.abort();
      controllers.delete(data.id);
    } else {
      port.postMessage(data);
    }
  };
  port.onmessage = ({ data }) => toWorker.port1.postMessage(data);
  frame.addEventListener("load", () => frame.contentWindow.postMessage(event.data, "*", [toWorker.port2]), { once: true });
  document.body.append(frame);
};
`;

/**
 * The document of a sandboxed plugin's frame. It may connect to the declared
 * hosts, and holds the worker's own frame, which may connect nowhere. Eval and
 * WebAssembly stay as the page has them. A `blob:` module a plugin builds
 * itself is still allowed by the policy, and Chromium loads it; WebKit refuses
 * one from a worker started from `data:`.
 */
export function buildSandboxFrame(permissions: readonly string[]): string {
  return frameHtml(connectSources(permissions), fetchRelay(declaredHosts(permissions)));
}

/**
 * Start `bootstrapSource` as a worker inside a hidden sandboxed frame showing
 * `frameDocument`. Messages posted before the frame has loaded wait in the
 * port. It reads nothing outside its own body: sandboxFence.spec.ts runs it
 * in a page from its source text.
 */
export function spawnInFrame(bootstrapSource: string, frameDocument: string): WorkerLike {
  // A node in the page can shadow a property of `document` by its name, so
  // the two used here are taken off the prototype.
  const frame = Document.prototype.createElement.call(document, "iframe") as HTMLIFrameElement;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.hidden = true;
  // A srcdoc frame is the one kind the page's `frame-src 'none'` lets load.
  frame.srcdoc = frameDocument;
  const { port1, port2 } = new MessageChannel();
  // A frame the engine refuses to load says nothing, and the plugin would
  // wait on it forever. The worker's frame, the inner one, says it started.
  const unstarted = setTimeout(() => worker.onerror?.("its frame did not start"), 10_000);
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (message) => port1.postMessage(message),
    // Removing the frame ends its worker.
    terminate() {
      clearTimeout(unstarted);
      port1.close();
      frame.remove();
    },
  };
  port1.onmessage = ({ data }) => {
    if (data?.type === "frame-ready") clearTimeout(unstarted);
    else if (data?.type === "worker-error") worker.onerror?.(data.message);
    else worker.onmessage?.({ data });
  };
  frame.addEventListener(
    "load",
    // The frame's origin is opaque, so no narrower target origin names it.
    () => frame.contentWindow?.postMessage(bootstrapSource, "*", [port2]),
    { once: true },
  );
  (Reflect.get(Document.prototype, "body", document) as HTMLElement).append(frame);
  return worker;
}
