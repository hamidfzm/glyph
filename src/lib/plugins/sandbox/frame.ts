// A sandboxed plugin's worker is started inside a frame of its own. A module
// import with a type attribute (`import(url, { with: { type: "json" } })`, or
// "text") is a GET the engine checks against `connect-src`, which the page
// leaves open, and import() is syntax the bootstrap cannot remove. The frame's
// policy applies on top of the page's and names the declared hosts alone, and
// its sandbox gives the worker an origin apart from the app's.
import type { WorkerLike } from "./sandbox";

// The manifest parser's rule for a `network:` host (parse_permissions in
// src-tauri/src/commands/plugins/manifest.rs). Held here too because the host
// is written into a policy: anything else is left out, not escaped.
const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;

/** The `connect-src` sources for a plugin's permissions: `http` and `https`
 * to each declared host or a subdomain of it, on any port. */
export function connectSources(permissions: readonly string[]): string {
  const sources: string[] = [];
  for (const permission of permissions) {
    if (!permission.startsWith("network:")) continue;
    const host = permission.slice("network:".length);
    if (!HOST.test(host) || host.endsWith(".localhost")) continue;
    sources.push(`http://${host}:*`, `https://${host}:*`);
    // The webview's own hosts (asset.localhost, ipc.localhost, tauri.localhost)
    // are subdomains of localhost, so a declared localhost is that name alone.
    if (host !== "localhost") sources.push(`http://*.${host}:*`, `https://*.${host}:*`);
  }
  return sources.join(" ") || "'none'";
}

// Runs in the frame: starts the worker from the source the host sends and
// passes messages between it and the host's port. The plugin's code runs in
// the worker, a realm apart from this one.
const RELAY = `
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
    port.onmessage = (message) => worker.postMessage(message.data);
  } catch (error) {
    failed(String(error));
  }
};
`;

/**
 * The document of a sandboxed plugin's frame: its policy, then the relay. The
 * relay is a `data:` script because the policy the frame inherits from the
 * page allows no inline script; the worker and the plugin's module are
 * `data:` ones too, and eval and WebAssembly stay as the page has them. A
 * `blob:` module a plugin builds itself is still allowed by the policy, and
 * Chromium loads it; WebKit refuses one from a worker started from `data:`.
 */
export function buildSandboxFrame(permissions: readonly string[]): string {
  const policy = `default-src 'none'; script-src data: blob: 'unsafe-eval' 'wasm-unsafe-eval'; connect-src ${connectSources(permissions)}`;
  return `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="${policy}"><script src="data:text/javascript;base64,${btoa(RELAY)}"></script>`;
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
  // wait on it forever.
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
