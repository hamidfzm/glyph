import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "@playwright/test";

const conf = JSON.parse(
  readFileSync(new URL("../../../src-tauri/tauri.conf.json", import.meta.url), "utf-8"),
);

/** The production CSP as shipped in tauri.conf.json, written as a header. */
export const shippedCsp: string = Object.entries(conf.app.security.csp as Record<string, string>)
  .map(([directive, sources]) => `${directive} ${sources}`)
  .join("; ");

// Synthetic origins; page.route intercepts before DNS so nothing is fetched.
export const ORIGIN = "http://glyph-csp-smoke.test";
export const REMOTE = "https://glyph-remote-smoke.test";

interface RoutedFile {
  contentType: string;
  body: string | Buffer;
  headers?: Record<string, string>;
}

interface CspProbeOptions {
  csp: string;
  /** Module script that runs the probe and reports into document.title. */
  runJs: string;
  /** Extra routed files, keyed by absolute pathname (e.g. "/d2.js"). */
  files?: Record<string, RoutedFile>;
  /** Markup inserted before the probe script. */
  bodyHtml?: string;
  /** Markup for the head, where the app's own stylesheet is linked. */
  headHtml?: string;
  /** The title prefix the probe reports with (e.g. "D2_"). */
  titlePrefix: string;
  /** The page's origin, for a probe that needs a secure context (a loopback host). */
  origin?: string;
  /**
   * Serve the page from a real loopback server at `http://localhost:<port>`
   * instead of a routed origin (`origin` is then ignored). Chromium refuses a
   * routed page's requests to a real loopback server as reaching a local
   * network from a public one.
   */
  loopback?: boolean;
  /**
   * Filled with the URL of each request a routed host answered. Chromium
   * reports a request event for a load its CSP then blocks, so an event is
   * not proof that anything was sent.
   */
  served?: string[];
}

// The probe script is served as a separate file: the CSP under test has no
// 'unsafe-inline' in script-src (the real app loads scripts via 'self' too),
// so an inline <script> would be blocked before the probe ever ran.
export async function runCspProbe(page: Page, opts: CspProbeOptions): Promise<string> {
  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${opts.csp}">
${opts.headHtml ?? ""}
</head>
<body>
${opts.bodyHtml ?? ""}
<script type="module" src="/run.js"></script>
</body>
</html>`;

  const files: Record<string, RoutedFile> = {
    "/run.js": { contentType: "text/javascript", body: opts.runJs },
    ...opts.files,
  };
  const answer = (url: string): RoutedFile => {
    opts.served?.push(url);
    return files[new URL(url).pathname] ?? { contentType: "text/html", body: html };
  };
  let pageOrigin = opts.origin ?? ORIGIN;
  const server = opts.loopback
    ? createServer((req, res) => {
        const file = answer(`${pageOrigin}${req.url}`);
        res.writeHead(200, { "content-type": file.contentType, ...file.headers });
        res.end(file.body);
      })
    : undefined;
  if (server) {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    pageOrigin = `http://localhost:${(server.address() as AddressInfo).port}`;
  }
  for (const origin of server ? [REMOTE] : [pageOrigin, REMOTE]) {
    await page.route(`${origin}/**`, (route) => route.fulfill(answer(route.request().url())));
  }
  try {
    await page.goto(`${pageOrigin}/`);
    await page.waitForFunction((prefix) => document.title.startsWith(prefix), opts.titlePrefix);
    return await page.title();
  } finally {
    server?.close();
  }
}
