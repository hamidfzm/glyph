import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

/** A policy as `tauri.conf.json` writes it: one header string, or directives mapped to their sources. */
export type CspConfig = string | Record<string, string | string[]>;

type Directives = Record<string, string[]>;

interface TauriConfig {
  app: { security: { csp?: CspConfig | null; devCsp?: CspConfig | null } };
}

// The config Tauri merges over tauri.conf.json on a desktop, by Node's name for the OS.
// Tauri takes every OS but Windows and macOS for Linux.
const PLATFORM_CONFIG: Partial<Record<NodeJS.Platform, string>> = {
  win32: "tauri.windows.conf.json",
  darwin: "tauri.macos.conf.json",
};

// A mobile dev build loads the dev server through Tauri's proxy, with HMR on the
// TAURI_DEV_HOST origin, which devCsp does not name. The CLI takes TAURI_ENV_PLATFORM
// from the target triple, so 32-bit ARM Android is "androideabi".
const MOBILE_PLATFORM = /^(android|ios)/;

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** RFC 7396 JSON Merge Patch, which Tauri applies to lay a platform's config over tauri.conf.json. */
export function mergePatch(target: unknown, patch: unknown): unknown {
  if (!isObject(patch)) return patch;
  const merged = isObject(target) ? { ...target } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete merged[key];
    else merged[key] = mergePatch(merged[key], value);
  }
  return merged;
}

/** Each directive of a policy with its sources, whichever form the config wrote it in. */
export function cspDirectives(policy: CspConfig): Directives {
  const split = (sources: string) => sources.split(/\s+/).filter(Boolean);
  if (typeof policy !== "string") {
    return Object.fromEntries(
      Object.entries(policy).map(([name, sources]) => [
        name,
        Array.isArray(sources) ? sources : split(sources),
      ]),
    );
  }
  const directives = policy
    .split(";")
    .map(split)
    .filter((tokens) => tokens.length > 0);
  return Object.fromEntries(directives.map(([name, ...sources]) => [name, sources]));
}

const formatCsp = (directives: Directives) =>
  Object.entries(directives)
    .map(([name, sources]) => [name, ...sources].join(" "))
    .join("; ");

function tauriConfig(tauriDir: string, platform: NodeJS.Platform): TauriConfig {
  const read = (file: string): unknown =>
    JSON.parse(readFileSync(path.join(tauriDir, file), "utf8"));
  const platformFile = PLATFORM_CONFIG[platform] ?? "tauri.linux.conf.json";
  const shared = read("tauri.conf.json");
  const merged = existsSync(path.join(tauriDir, platformFile))
    ? mergePatch(shared, read(platformFile))
    : shared;
  return merged as TauriConfig;
}

/**
 * The policy a dev build on `platform` gives its pages: `devCsp` (or `csp` when there is
 * none) after the platform's config is merged in, with `nonce` added to `script-src` the
 * way Tauri adds a page's own script hashes to the pages it serves.
 */
export function devCspHeader(
  tauriDir: string,
  platform: NodeJS.Platform,
  nonce: string,
): string | undefined {
  const { csp, devCsp: devPolicy } = tauriConfig(tauriDir, platform).app.security;
  const policy = devPolicy ?? csp;
  if (policy == null) return undefined;
  const directives = cspDirectives(policy);
  const scriptSrc = directives["script-src"] ?? [];
  // script-src alone: a nonce in style-src would switch off its 'unsafe-inline', which
  // the styles the app adds at runtime need (why dangerousDisableAssetCspModification
  // lists it). Tauri adds 'self' too when it adds a hash or nonce to a directive.
  directives["script-src"] = [
    ...scriptSrc,
    ...(scriptSrc.includes("'self'") ? [] : ["'self'"]),
    `'nonce-${nonce}'`,
  ];
  return formatCsp(directives);
}

/**
 * Sends the dev policy with the dev server's pages. A desktop dev window loads
 * `build.devUrl` from this server, and Tauri attaches `devCsp` only to the pages it
 * serves itself, so without this a dev build runs with no CSP at all.
 */
export function devCsp(tauriDir: string): Plugin {
  // One nonce for the server's run: a document renders after the page loads, so nothing in
  // it passes through Vite, which is what puts the nonce on a page's scripts.
  const nonce = randomBytes(16).toString("base64");
  return {
    name: "glyph:dev-csp",
    apply: (_config, { command, isPreview }) =>
      command === "serve" &&
      !isPreview &&
      !MOBILE_PLATFORM.test(process.env.TAURI_ENV_PLATFORM ?? ""),
    // Vite puts the nonce on every script tag of the page, the inline theme script
    // in index.html and React's refresh preamble among them.
    config: () => ({ html: { cspNonce: nonce } }),
    configureServer(server) {
      // Installed after Vite's own middlewares, which answer every module and asset
      // request, so only a page (`/` turned into `/index.html`) or a 404 reaches it:
      // the policy goes with pages, as Tauri sends it, and a worker script gets none,
      // as in the shipped app. Read on each page, so a Tauri config edit applies on reload.
      // Vite's page for an index.html that fails to transform comes up blank under the
      // policy; its error is in the terminal.
      return () => {
        server.middlewares.use((_req, res, next) => {
          const header = devCspHeader(tauriDir, process.platform, nonce);
          if (header) res.setHeader("Content-Security-Policy", header);
          next();
        });
      };
    },
  };
}
