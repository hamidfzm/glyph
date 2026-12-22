import { afterEach, describe, expect, it, vi } from "vitest";
import { carryFetch, isCovered } from "./carryFetch";
import type { FetchRequest, FetchResult } from "./protocol";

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

  it("covers a declared IPv4 address, however the URL spells it, and nothing under it", () => {
    for (const url of ["http://192.168.0.1:8080/x", "https://192.168.1/", "http://0xc0a80001/"]) {
      expect(isCovered(["192.168.0.1"], url), url).toBe(true);
    }
    for (const url of ["http://192.168.0.2/", "http://1.192.168.0.1/", "http://x.192.168.0.1/"]) {
      expect(isCovered(["192.168.0.1"], url), url).toBe(false);
    }
  });

  it.each(["1", "0.1", "0.0.1", "168.0.1", "254", "169.254"])(
    "covers no address that ends in a declared %s",
    (host) => {
      for (const url of [
        "http://192.168.0.1/",
        "http://127.0.0.1:11434/",
        "http://169.254.169.254/",
      ]) {
        expect(isCovered([host], url), url).toBe(false);
      }
    },
  );

  it("covers the subdomains of a name that has digits but does not end in a number", () => {
    for (const host of ["10.0.0.1.example.com", "host1", "node.lan2"]) {
      expect(isCovered([host], `https://api.${host}/`), host).toBe(true);
    }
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
    integrity: "sha256-abc",
    cache: "no-store",
    ...overrides,
  });
  const covered = (url: string) => isCovered(["example.com"], url);

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Carries one request; what the worker would be sent, and what it would hold.
  async function carry(response: Response | Error, reply = vi.fn(), sent = request()) {
    reply.mockName("reply");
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
    expect(init).toMatchObject({
      method: "POST",
      integrity: "sha256-abc",
      cache: "no-store",
      redirect: "error",
      credentials: "omit",
    });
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
    await vi.waitFor(() => expect(controllers.size).toBe(0));
  });

  it("aborts the request of a body the plugin cancels unread, then frees it", async () => {
    const { result, controllers } = await carry(new Response("pong"));
    const controller = controllers.get(7) as AbortController;
    await ((result as Extract<FetchResult, { ok: true }>).body as ReadableStream).cancel();
    await vi.waitFor(() => expect(controllers.size).toBe(0));
    expect(controller.signal.aborted).toBe(true);
  });

  it("sends the body whole to an engine that cannot transfer a stream", async () => {
    const reply = vi.fn().mockImplementationOnce(() => {
      throw new DOMException("not transferable", "DataCloneError");
    });
    const { result } = await carry(new Response("pong"), reply);
    expect(reply).toHaveBeenCalledTimes(2);
    const ok = result as Extract<FetchResult, { ok: true }>;
    expect(new TextDecoder().decode(ok.body as ArrayBuffer)).toBe("pong");
    expect(reply.mock.lastCall?.[1]).toEqual([ok.body]);
  });

  it.each([204, 205, 304])(
    "sends no body for a %i, whose stream the engine keeps",
    async (status) => {
      // A Response cannot be built with both, so this is what the engine hands back.
      const stream = new ReadableStream();
      const engineResponse = {
        status,
        statusText: "",
        headers: new Headers(),
        url: "",
        body: stream,
      };
      const { result, controllers } = await carry(engineResponse as unknown as Response);
      expect(result).toMatchObject({ ok: true, status, body: null });
      expect(controllers.size).toBe(0);
      // Cancelled, so the connection is not held open for it.
      expect(stream.locked).toBe(false);
      await expect(stream.getReader().closed).resolves.toBeUndefined();
    },
  );

  it("reports a body that fails while it is read whole", async () => {
    const reply = vi.fn().mockImplementationOnce(() => {
      throw new DOMException("not transferable", "DataCloneError");
    });
    const broken = new ReadableStream({
      start: (controller) => controller.error(new Error("connection reset")),
    });
    const { result, controllers } = await carry(new Response(broken), reply);
    expect(result).toEqual({
      type: "fetch-result",
      id: 7,
      ok: false,
      error: expect.stringContaining("connection reset"),
    });
    expect(controllers.size).toBe(0);
  });

  it("reports a refusal that is not an Error by its text", async () => {
    const fetch = vi.fn(() => Promise.reject("offline"));
    vi.stubGlobal("fetch", fetch);
    const reply = vi.fn();
    await carryFetch(covered, request(), new Map(), reply);
    expect(reply).toHaveBeenCalledWith(
      { type: "fetch-result", id: 7, ok: false, error: "offline" },
      [],
    );
  });

  it("reports a request the network refused", async () => {
    const { result, controllers } = await carry(new TypeError("Failed to fetch"));
    expect(result).toEqual({
      type: "fetch-result",
      id: 7,
      ok: false,
      error: "Failed to fetch",
    });
    expect(controllers.size).toBe(0);
  });
});
