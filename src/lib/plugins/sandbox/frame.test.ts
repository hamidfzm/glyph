import { afterEach, describe, expect, it, vi } from "vitest";
import { isCovered } from "./carryFetch";
import { buildSandboxFrame, connectSources, declaredHosts, spawnInFrame } from "./frame";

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

  it.each(["127.0.0.1", "192.168.0.1", "0.0.1", "0.1", "1", "254", "169.254"])(
    "gives %s no wildcard, which would cover other addresses",
    (host) => {
      expect(connectSources([`network:${host}`])).toBe(`http://${host}:* https://${host}:*`);
    },
  );

  it("covers the subdomains of a name that has digits but does not end in a number", () => {
    for (const host of ["10.0.0.1.example.com", "host1", "node.lan2"]) {
      expect(connectSources([`network:${host}`])).toContain(` https://*.${host}:*`);
    }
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

// The rule is written twice, since isCovered runs from its source text.
describe("the policy and the frame's own check", () => {
  const allowedBy = (sources: string, url: string) => {
    const { protocol, hostname } = new URL(url);
    return sources.split(" ").some((source) => {
      if (!source.startsWith(`${protocol}//`)) return false;
      const host = source.replace(/^https?:\/\//, "").replace(/:\*$/, "");
      return host.startsWith("*.") ? hostname.endsWith(host.slice(1)) : hostname === host;
    });
  };

  it.each([
    [["example.com"], ["http://example.com/", "http://api.example.com/"]],
    [["localhost"], ["http://localhost/"]],
    [["127.0.0.1"], ["http://127.0.0.1/"]],
    [
      ["0.1", "example.com"],
      ["http://example.com/", "http://api.example.com/"],
    ],
    [["1", "0.1", "0.0.1", "168.0.1"], []],
    [["254", "169.254", "254.169.254"], []],
    [["127.1", "2130706433", "127.0.0.01", "0x7f000001", "0x1", "0.0x1"], []],
  ])("cover the same hosts when %j are declared", (declared, covered) => {
    const permissions = declared.map((host) => `network:${host}`);
    const urls = [
      "http://example.com/",
      "http://api.example.com/",
      "http://localhost/",
      "http://asset.localhost/",
      "http://127.0.0.1/",
      "http://192.168.0.1/",
      "http://169.254.169.254/",
      "https://169.254.169.254/",
    ];
    expect(urls.filter((url) => allowedBy(connectSources(permissions), url))).toEqual(covered);
    expect(urls.filter((url) => isCovered(declaredHosts(permissions), url))).toEqual(covered);
  });
});

describe("declaredHosts", () => {
  it("keeps the plain names and none of the webview's own hosts", () => {
    expect(
      declaredHosts([
        "workspace:read",
        "network:asset.localhost",
        "network:ipc.localhost",
        "network:localhost",
        "network:Example.com",
        "network:api.example.com",
      ]),
    ).toEqual(["localhost", "api.example.com"]);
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
  const relayOf = (html: string) => {
    const doc = parse(html);
    const [script, ...others] = doc.querySelectorAll("script");
    expect(others).toEqual([]);
    expect(doc.querySelector("meta + script")).toBe(script);
    const encoded = / src="data:text\/javascript;base64,([^"]+)"/.exec(html)?.[1] as string;
    expect(script.src).toBe(`data:text/javascript;base64,${encoded}`);
    return atob(encoded);
  };

  it("starts the worker in a frame of its own that connects nowhere, whatever is declared", () => {
    const relay = relayOf(buildSandboxFrame(["network:example.com"]));
    expect(relay).toContain("carryFetch");
    const srcdoc = /frame\.srcdoc = (".*");\n/.exec(relay)?.[1] as string;
    const inner = JSON.parse(srcdoc) as string;
    expect(parse(inner).querySelector("meta")?.content).toBe(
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
