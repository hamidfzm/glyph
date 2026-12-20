// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import {
  createServer as createHttpServer,
  get,
  type IncomingHttpHeaders,
  type Server,
} from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Window } from "happy-dom";
import {
  type ConfigEnv,
  createServer,
  mergeConfig,
  type UserConfigFnPromise,
  type ViteDevServer,
} from "vite";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cspDirectives, devCsp, devCspHeader, mergePatch } from "./devCsp";

const repoFile = (file: string) => fileURLToPath(new URL(`../../${file}`, import.meta.url));

// A plain request: the test setup stubs fetch for the whole suite.
function request(
  url: URL,
): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    get(url, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () =>
        resolve({ status: response.statusCode ?? 0, headers: response.headers, body }),
      );
    }).on("error", reject);
  });
}

describe("mergePatch", () => {
  // The examples of RFC 7396, appendix A.
  it.each([
    [{ a: "b" }, { a: "c" }, { a: "c" }],
    [{ a: "b" }, { b: "c" }, { a: "b", b: "c" }],
    [{ a: "b" }, { a: null }, {}],
    [{ a: "b", b: "c" }, { a: null }, { b: "c" }],
    [{ a: ["b"] }, { a: "c" }, { a: "c" }],
    [{ a: "c" }, { a: ["b"] }, { a: ["b"] }],
    [{ a: { b: "c" } }, { a: { b: "d", c: null } }, { a: { b: "d" } }],
    [{ a: [{ b: "c" }] }, { a: [1] }, { a: [1] }],
    [
      ["a", "b"],
      ["c", "d"],
      ["c", "d"],
    ],
    [{ a: "b" }, ["c"], ["c"]],
    [{ a: "foo" }, null, null],
    [{ e: null }, { a: 1 }, { e: null, a: 1 }],
    [[1, 2], { a: "b", c: null }, { a: "b" }],
    [{}, { a: { bb: { ccc: null } } }, { a: { bb: {} } }],
  ])("merges %j with %j into %j", (target, patch, merged) => {
    expect(mergePatch(target, patch)).toEqual(merged);
  });
});

describe("cspDirectives", () => {
  it("reads the header form and the object form alike", () => {
    const directives = { "default-src": ["'self'"], "img-src": ["'self'", "data:"] };
    expect(cspDirectives("default-src 'self';  img-src 'self' data: ;")).toEqual(directives);
    expect(cspDirectives({ "default-src": "'self'", "img-src": ["'self'", "data:"] })).toEqual(
      directives,
    );
  });
});

const fixtureDirs: string[] = [];
// A src-tauri folder holding the given configs, by file name.
function tauriDir(configs: Record<string, unknown>) {
  const dir = mkdtempSync(path.join(tmpdir(), "glyph-dev-csp-"));
  fixtureDirs.push(dir);
  for (const [file, config] of Object.entries(configs)) {
    writeFileSync(path.join(dir, file), JSON.stringify(config));
  }
  return dir;
}
const security = (policies: object) => ({ app: { security: policies } });

afterAll(() => {
  for (const dir of fixtureDirs) rmSync(dir, { recursive: true, force: true });
});

describe("devCspHeader", () => {
  const shared = security({
    csp: "default-src 'self'; object-src 'none'",
    devCsp: {
      "default-src": "'self' http://localhost:1420",
      "media-src": "'self' asset: https:",
      "script-src": "'self' blob:",
    },
  });
  const withLinux = () =>
    tauriDir({
      "tauri.conf.json": shared,
      "tauri.linux.conf.json": security({ devCsp: { "media-src": "'self' https:" } }),
    });

  it("merges the platform's config over the shared one before reading devCsp", () => {
    expect(devCspHeader(withLinux(), "linux", "n0nce")).toBe(
      "default-src 'self' http://localhost:1420; media-src 'self' https:; script-src 'self' blob: 'nonce-n0nce'",
    );
  });

  it("reads the Linux config on any OS but Windows and macOS, as Tauri does", () => {
    expect(devCspHeader(withLinux(), "freebsd", "n0nce")).toBe(
      devCspHeader(withLinux(), "linux", "n0nce"),
    );
  });

  it("reads the shared devCsp on a platform without a config of its own", () => {
    expect(devCspHeader(withLinux(), "win32", "n0nce")).toBe(
      "default-src 'self' http://localhost:1420; media-src 'self' asset: https:; script-src 'self' blob: 'nonce-n0nce'",
    );
  });

  it("falls back to csp without a devCsp, adding script-src with 'self' as Tauri does", () => {
    const dir = tauriDir({
      "tauri.conf.json": shared,
      "tauri.macos.conf.json": security({ devCsp: null }),
    });
    expect(devCspHeader(dir, "darwin", "n0nce")).toBe(
      "default-src 'self'; object-src 'none'; script-src 'self' 'nonce-n0nce'",
    );
  });

  it("sends nothing only when the config has no policy at all", () => {
    expect(devCspHeader(tauriDir({ "tauri.conf.json": security({}) }), "win32", "n0nce")).toBe(
      undefined,
    );
    const empty = tauriDir({ "tauri.conf.json": security({ devCsp: "" }) });
    expect(devCspHeader(empty, "win32", "n0nce")).toBe("script-src 'self' 'nonce-n0nce'");
  });
});

describe("devCsp", () => {
  const applies = (env: ConfigEnv) => {
    const { apply } = devCsp(repoFile("src-tauri"));
    if (typeof apply !== "function") throw new Error("devCsp decides per command");
    return apply({}, env);
  };

  afterEach(() => vi.unstubAllEnvs());

  it("applies to the desktop dev server alone", () => {
    expect(applies({ command: "serve", mode: "development" })).toBe(true);
    expect(applies({ command: "serve", mode: "production", isPreview: true })).toBe(false);
    expect(applies({ command: "build", mode: "production" })).toBe(false);
  });

  // What the Tauri CLI sets: "androideabi" comes from armv7-linux-androideabi.
  it.each([
    ["windows", true],
    ["darwin", true],
    ["linux", true],
    ["android", false],
    ["androideabi", false],
    ["ios", false],
  ])("under TAURI_ENV_PLATFORM=%s, applies: %s", (platform, applied) => {
    vi.stubEnv("TAURI_ENV_PLATFORM", platform);
    expect(applies({ command: "serve", mode: "development" })).toBe(applied);
  });

  it("reads the config on each page, sending no header while it has no policy", () => {
    const dir = tauriDir({ "tauri.conf.json": security({}) });
    const { configureServer } = devCsp(dir);
    const use = vi.fn();
    const installAfterVite = (configureServer as (server: unknown) => () => void)({
      middlewares: { use },
    });
    installAfterVite();
    const setHeader = vi.fn();
    const next = vi.fn();
    const [servePage] = use.mock.calls[0];
    servePage({}, { setHeader }, next);
    expect(setHeader).not.toHaveBeenCalled();

    const edited = security({ devCsp: { "img-src": "'none'" } });
    writeFileSync(path.join(dir, "tauri.conf.json"), JSON.stringify(edited));
    servePage({}, { setHeader }, next);
    expect(setHeader).toHaveBeenCalledExactlyOnceWith(
      "Content-Security-Policy",
      expect.stringContaining("img-src 'none'"),
    );
    expect(next).toHaveBeenCalledTimes(2);
  });
});

describe("the dev server", () => {
  let vite: ViteDevServer;
  let http: Server;
  let origin: URL;
  let cacheDir: string;

  beforeAll(async () => {
    cacheDir = mkdtempSync(path.join(tmpdir(), "glyph-dev-csp-cache-"));
    // The project's own config, imported through Vitest so its plugins count toward coverage.
    const { default: viteConfig }: { default: UserConfigFnPromise } = await import(
      pathToFileURL(repoFile("vite.config.ts")).href
    );
    const config = await viteConfig({ command: "serve", mode: "development" });
    vite = await createServer(
      mergeConfig(config, {
        configFile: false,
        root: repoFile("."),
        logLevel: "silent",
        cacheDir,
        optimizeDeps: { noDiscovery: true, include: [] },
        // On a port of the test's own, so a dev server already on 1420 is left alone.
        server: { middlewareMode: true, ws: false },
      }),
    );
    http = createHttpServer(vite.middlewares);
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    origin = new URL(`http://127.0.0.1:${(http.address() as AddressInfo).port}/`);
  }, 60_000);

  afterAll(async () => {
    http?.close();
    await vite?.close();
    rmSync(cacheDir, { recursive: true, force: true });
  });

  // The first page waits on Vite's transforms, seconds on a busy machine.
  it("sends the Tauri config's devCsp with its page, with a nonce on every script", {
    timeout: 30_000,
  }, async () => {
    const { headers, body: html } = await request(origin);
    const page = new new Window().DOMParser().parseFromString(html, "text/html");
    const nonce = page.querySelector('meta[property="csp-nonce"]')?.getAttribute("nonce") ?? "";
    const header = headers["content-security-policy"]?.toString() ?? "";

    expect(header).toBe(devCspHeader(repoFile("src-tauri"), process.platform, nonce));
    const directives = cspDirectives(header);
    expect(directives["script-src"]).toContain(`'nonce-${nonce}'`);
    expect(directives["script-src"]).not.toContain("'unsafe-inline'");
    expect(directives["connect-src"]).toContain("ws://localhost:1420");
    // A nonce in style-src would switch off the 'unsafe-inline' the app's runtime styles need.
    expect(directives["style-src"]).toContain("'unsafe-inline'");
    expect(directives["style-src"]).not.toContain(`'nonce-${nonce}'`);
    // The theme script, React's refresh preamble, Vite's client and the entry.
    const scripts = [...page.querySelectorAll("script")];
    expect(scripts.length).toBeGreaterThanOrEqual(4);
    for (const script of scripts) expect(script.getAttribute("nonce")).toBe(nonce);
  });

  it("sends no policy with the scripts it serves, as the shipped app does", async () => {
    const { status, headers } = await request(new URL("@vite/client", origin));
    expect(status).toBe(200);
    expect(headers["content-security-policy"]).toBeUndefined();
  });
});
