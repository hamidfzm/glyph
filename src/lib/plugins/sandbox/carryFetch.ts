// The fetch a sandboxed plugin's worker asks the frame around it for
// (frame.ts). Both functions run in that frame from their source text, so
// each names nothing outside itself.
import type { FetchRequest, FetchResult } from "./protocol";

/**
 * Does `url` name a declared host or a subdomain of it, over http or https?
 * A declared localhost, IPv4 address or numeric end of one has no subdomains.
 * The same rule as `connectSources` in frame.ts.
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
  return hosts.some((declared) => {
    const exact = declared === "localhost" || /(^|\.)\d+$/.test(declared);
    return host === declared || (!exact && host.endsWith(`.${declared}`));
  });
}

/**
 * Make the fetch a plugin asked for, if `covered` allows its URL, and send the
 * worker the response with its body as a stream. A redirect is refused: the
 * check sees the first URL only. No credentials go with it. `controllers`
 * holds each request's AbortController until its body is done, for the
 * worker's abort.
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
  const failed = (error: unknown) => {
    controllers.delete(id);
    const message = error instanceof Error ? error.message : String(error);
    reply({ type: "fetch-result", id, ok: false, error: message }, []);
  };
  const controller = new AbortController();
  controllers.set(id, controller);
  let response: Response;
  try {
    response = await fetch(url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      integrity: request.integrity,
      cache: request.cache,
      redirect: "error",
      credentials: "omit",
      signal: controller.signal,
    });
  } catch (error) {
    return failed(error);
  }
  // The engine keeps a stream on a response whose status has no body, and a
  // Response built with one for such a status throws.
  const stream = [204, 205, 304].includes(response.status) ? null : response.body;
  let body: ReadableStream<Uint8Array> | null = null;
  if (stream) {
    const pipe = new TransformStream<Uint8Array, Uint8Array>();
    // Settles when the body ends, fails or is cancelled by the plugin. A
    // cancel also aborts the request: WebKit keeps the load going otherwise.
    stream
      .pipeTo(pipe.writable)
      .catch(() => controllers.get(id)?.abort())
      .finally(() => controllers.delete(id));
    body = pipe.readable;
  } else {
    await response.body?.cancel();
    controllers.delete(id);
  }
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
    try {
      const whole = await new Response(body).arrayBuffer();
      reply({ ...result, body: whole }, [whole]);
    } catch (error) {
      failed(error);
    }
  }
}
