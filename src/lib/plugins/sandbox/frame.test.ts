import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSandboxFrame, carryFetch, connectSources, isCovered, spawnInFrame } from "./frame";
import type { FetchRequest, FetchResult } from "./protocol";

describe("connectSources", () => {
  it("covers a declared host and its subdomains, on http and https and any port", () => {
    expect(connectSources(["workspace:read", "network:api.example.com"])).toBe(
      "http://api.example.com:* https://api.example.com:* http://*.api.example.com:* https://*.api.example.com:*",
    );
  });

  it("covers every declared host", () => {
    expect(connectSources(["network:a.test", "network:10.0.0.7"]).split(" ")).toEqual(
      expect.arrayContaining(["https://a.test:*", "https://10.0.0.7:*"]),
    );
  });

  it("allows nothing when no host is declared", () => {
    expect(connectSources([])).toBe("'none'");
    expect(connectSources(["workspace:read"])).toBe("'none'");
  });

  it("keeps a declared localhost off the webview's own hosts, which are its subdomains", () => {
    expect(connectSources(["network:localhost"])).toBe("http://localhost:* https://localhost:*");
  });

  it.each([
    "",
    "*",
    "asset.localhost",
    "x.ipc.localhost",
    "Example.com",
    "example.com.",
    "example..com",
    "example.com:443",
    "example.com/path",
    "example.com https:",
    "example.com; script-src *",
    'example.com"><script>',
    "[::1]",
  ])("leaves out the host %j, which the manifest parser refuses", (host) => {
    expect(connectSources([`network:${host}`])).toBe("'none'");
  });
});

describe("isCovered", () => {
  it("covers a declared host and its subdomains, on http and https", () => {
    for (const url of [
      "https://example.com/x",
      "https://api.example.com/x",
      "http://a.b.example.com:8080/",
    ]) {
      expect(isCovered(["example.com"], url), url).toBe(true);
    }
  });

  it.each([
    "https://evil.com/",
    "https://notexample.com/",
    "https://example.com.evil.net/",
    // A trailing dot is left to no one: the frame's policy is not asked.
    "https://example.com./x",
    "ws://example.com/",
    "file:///etc/passwd",
    "not a url",
  ])("refuses %s when example.com is declared", (url) => {
    expect(isCovered(["example.com"], url)).toBe(false);
  });

  it("covers nothing when no host is declared", () => {
    expect(isCovered([], "https://example.com/")).toBe(false);
  });

  it("keeps a declared localhost to that name, off the webview's own hosts", () => {
    expect(isCovered(["localhost"], "http://localhost:11434/api/tags")).toBe(true);
    for (const url of [
      "http://asset.localhost/%2Fhome%2Fme%2F.env",
      "https://asset.localhost/x",
      "asset://localhost/x",
      "http://ipc.localhost/read_file",
      "http://tauri.localhost/",
    ]) {
      expect(isCovered(["localhost"], url), url).toBe(false);
    }
  });
});

describe("carryFetch", () => {
  const request = (overrides: Partial<FetchRequest> = {}): FetchRequest => ({
    type: "fetch",
    id: 7,
    url: "https://example.com/x",
    method: "POST",
    headers: [["x-plugin", "1"]],
    body: new TextEncoder().encode("ping").buffer,
    ...overrides,
  });
  const covered = (url: string) => isCovered(["example.com"], url);

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Carries one request; what the worker would be sent, and what it would hold.
  async function carry(response: Response | Error, reply = vi.fn(), sent = request()) {
    const fetch = vi.fn(() =>
      response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
    );
    vi.stubGlobal("fetch", fetch);
    const controllers = new Map<number, AbortController>();
    await carryFetch(covered, sent, controllers, reply);
    return { fetch, controllers, reply, result: reply.mock.lastCall?.[0] as FetchResult };
  }

  it("refuses a host that is not declared, without asking the network", async () => {
    const { fetch, result, controllers } = await carry(
      new Response("x"),
      vi.fn(),
      request({ url: "https://evil.test/" }),
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(result).toEqual({
      type: "fetch-result",
      id: 7,
      ok: false,
      error: "network access to https://evil.test/ is not covered by this plugin's permissions",
    });
    expect(controllers.size).toBe(0);
  });

  it("makes the request with no redirect and no credentials", async () => {
    const { fetch } = await carry(new Response("pong"));
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://example.com/x");
    expect(init).toMatchObject({ method: "POST", redirect: "error", credentials: "omit" });
    expect(init.headers).toEqual([["x-plugin", "1"]]);
    expect(new TextDecoder().decode(init.body as ArrayBuffer)).toBe("ping");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("hands over the response, its body as a transferred stream", async () => {
    const { reply, result, controllers } = await carry(
      new Response("pong", { status: 201, statusText: "Created", headers: { "x-host": "yes" } }),
    );
    expect(result).toMatchObject({
      type: "fetch-result",
      id: 7,
      ok: true,
      status: 201,
      statusText: "Created",
    });
    const ok = result as Extract<FetchResult, { ok: true }>;
    expect(ok.headers).toContainEqual(["x-host", "yes"]);
    expect(reply.mock.lastCall?.[1]).toEqual([ok.body]);
    // The abort stays possible until the body is read.
    expect(controllers.has(7)).toBe(true);
    expect(await new Response(ok.body).text()).toBe("pong");
    expect(controllers.size).toBe(0);
  });

  it("sends the body whole to an engine that cannot transfer a stream", async () => {
    const reply = vi.fn().mockImplementationOnce(() => {
      throw new DOMException("not transferable", "DataCloneError");
    });
    const { result } = await carry(new Response("pong"), reply);
    expect(reply).toHaveBeenCalledTimes(2);
    const ok = result as Extract<FetchResult, { ok: true }>;
    expect(new TextDecoder().decode(ok.body as ArrayBuffer)).toBe("pong");
    expect(reply.mock.lastCall?.[1]).toEqual([]);
  });

  it("frees the abort of a response with no body", async () => {
    const { result, controllers } = await carry(new Response(null, { status: 204 }));
    expect(result).toMatchObject({ ok: true, status: 204, body: null });
    expect(controllers.size).toBe(0);
  });

  it("reports a request the network refused", async () => {
    const { result, controllers } = await carry(new TypeError("Failed to fetch"));
    expect(result).toEqual({
      type: "fetch-result",
      id: 7,
      ok: false,
      error: "TypeError: Failed to fetch",
    });
    expect(controllers.size).toBe(0);
  });
});

describe("buildSandboxFrame", () => {
  const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

  it("carries a policy that connects to the declared hosts only", () => {
    const meta = parse(buildSandboxFrame(["network:example.com"])).querySelector("meta");
    expect(meta?.httpEquiv).toBe("Content-Security-Policy");
    expect(meta?.content).toBe(
      `default-src 'none'; script-src data: blob: 'unsafe-eval' 'wasm-unsafe-eval'; connect-src ${connectSources(["network:example.com"])}`,
    );
  });

  // The one script of a frame document, which follows its policy.
  const relayOf = (doc: Document) => {
    const [script, ...others] = doc.querySelectorAll("script");
    expect(others).toEqual([]);
    expect(doc.querySelector("meta + script")).toBe(script);
    const prefix = "data:text/javascript;base64,";
    expect(script.src.startsWith(prefix)).toBe(true);
    return atob(script.src.slice(prefix.length));
  };

  it("starts the worker in a frame of its own that connects nowhere, whatever is declared", () => {
    const relay = relayOf(parse(buildSandboxFrame(["network:example.com"])));
    expect(relay).toContain("carryFetch");
    const srcdoc = /frame\.srcdoc = (".*");\n/.exec(relay)?.[1] as string;
    const inner = parse(JSON.parse(srcdoc));
    expect(inner.querySelector("meta")?.content).toBe(
      "default-src 'none'; script-src data: blob: 'unsafe-eval' 'wasm-unsafe-eval'; connect-src 'none'",
    );
    expect(relayOf(inner)).toContain("new Worker(");
  });

  it("adds no markup for a host that is not a plain name", () => {
    const doc = parse(buildSandboxFrame(['network:x"><img src=x><meta content="']));
    expect(doc.querySelectorAll("meta, img")).toHaveLength(1);
    expect(doc.querySelector("meta")?.content).toContain("connect-src 'none'");
  });
});

describe("spawnInFrame", () => {
  const open: MessagePort[] = [];

  // Starts a worker and plays the frame's part: its load, and the far end of
  // the port the host hands it.
  function spawn() {
    const worker = spawnInFrame("bootstrap source", "<p>frame</p>");
    const frame = document.querySelector("iframe") as HTMLIFrameElement;
    const post = vi.fn();
    (frame.contentWindow as Window).postMessage = post;
    frame.dispatchEvent(new Event("load"));
    const [source, targetOrigin, [port]] = post.mock.calls[0] as [string, string, MessagePort[]];
    open.push(port);
    return { worker, frame, post, source, targetOrigin, port };
  }

  const nextMessage = (port: MessagePort) =>
    new Promise((resolve) => {
      port.onmessage = (event) => resolve(event.data);
    });

  afterEach(() => {
    vi.useRealTimers();
    for (const port of open.splice(0)) port.close();
    document.body.replaceChildren();
  });

  it("starts in a hidden frame that may run scripts but has no origin of the app's", () => {
    const { worker, frame } = spawn();
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame.hidden).toBe(true);
    expect(frame.srcdoc).toBe("<p>frame</p>");
    worker.terminate();
  });

  it("hands the loaded frame the worker's source, once", () => {
    const { worker, frame, post, source, targetOrigin } = spawn();
    expect(source).toBe("bootstrap source");
    expect(targetOrigin).toBe("*");
    frame.dispatchEvent(new Event("load"));
    expect(post).toHaveBeenCalledTimes(1);
    worker.terminate();
  });

  it("carries messages both ways over the port", async () => {
    const { worker, port } = spawn();
    const received = nextMessage(port);
    worker.postMessage({ type: "run-command", id: "x" });
    expect(await received).toEqual({ type: "run-command", id: "x" });

    const onmessage = vi.fn();
    worker.onmessage = onmessage;
    port.postMessage({ type: "activated" });
    await vi.waitFor(() => expect(onmessage).toHaveBeenCalledWith({ data: { type: "activated" } }));
    worker.terminate();
  });

  it("reports a worker that failed in the frame as an error, not a message", async () => {
    const { worker, port } = spawn();
    const onmessage = vi.fn();
    const onerror = vi.fn();
    worker.onmessage = onmessage;
    worker.onerror = onerror;
    port.postMessage({ type: "worker-error", message: "boom" });
    await vi.waitFor(() => expect(onerror).toHaveBeenCalledWith("boom"));
    expect(onmessage).not.toHaveBeenCalled();
    worker.terminate();
  });

  it("reports a frame that never starts, so the plugin's load fails", () => {
    vi.useFakeTimers();
    const { worker } = spawn();
    const onerror = vi.fn();
    worker.onerror = onerror;
    vi.advanceTimersByTime(9_999);
    expect(onerror).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onerror).toHaveBeenCalledWith("its frame did not start");
    worker.terminate();
  });

  it("waits as long as it takes on a frame that started", async () => {
    vi.useFakeTimers();
    const { worker, port } = spawn();
    const onmessage = vi.fn();
    const onerror = vi.fn();
    worker.onmessage = onmessage;
    worker.onerror = onerror;
    port.postMessage({ type: "frame-ready" });
    // Ports deliver in order, so once this one is in, so is the frame's.
    port.postMessage({ type: "notify", message: "up" });
    await vi.waitFor(() => expect(onmessage).toHaveBeenCalledTimes(1));
    vi.advanceTimersByTime(60_000);
    expect(onerror).not.toHaveBeenCalled();
    worker.terminate();
  });

  it("reports nothing about a frame it was told to remove", () => {
    vi.useFakeTimers();
    const { worker } = spawn();
    const onerror = vi.fn();
    worker.onerror = onerror;
    worker.terminate();
    vi.advanceTimersByTime(60_000);
    expect(onerror).not.toHaveBeenCalled();
  });

  it("mounts in the page's body when a node in the page shadows document.body", () => {
    const body = document.body;
    // What an engine does for a node named "body"; jsdom does not, so the
    // property is shadowed by hand.
    Object.defineProperty(document, "body", {
      value: document.createElement("form"),
      configurable: true,
    });
    Object.defineProperty(document, "createElement", { value: undefined, configurable: true });
    try {
      const worker = spawnInFrame("bootstrap source", "<p>frame</p>");
      expect(body.querySelector("iframe")).not.toBeNull();
      worker.terminate();
    } finally {
      Reflect.deleteProperty(document, "body");
      Reflect.deleteProperty(document, "createElement");
    }
  });

  it("removes the frame, and its worker with it, on terminate", () => {
    const { worker, frame } = spawn();
    worker.terminate();
    expect(frame.isConnected).toBe(false);
  });

  it("hands nothing to a frame that was removed before it loaded", () => {
    const worker = spawnInFrame("bootstrap source", "<p>frame</p>");
    const frame = document.querySelector("iframe") as HTMLIFrameElement;
    worker.terminate();
    expect(() => frame.dispatchEvent(new Event("load"))).not.toThrow();
    expect(document.querySelector("iframe")).toBeNull();
  });
});
