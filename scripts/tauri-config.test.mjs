import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cspDirectives, mergePatch } from "@/lib/devCsp";

const resolve = (file) => path.join(import.meta.dirname, "..", file);
const readJson = (file) => JSON.parse(readFileSync(resolve(file), "utf8"));

const LINUX_CONFIG = "src-tauri/tauri.linux.conf.json";
const shared = readJson("src-tauri/tauri.conf.json");
const linux = mergePatch(shared, existsSync(resolve(LINUX_CONFIG)) ? readJson(LINUX_CONFIG) : {});
const isAssetSource = (source) => source.startsWith("asset:") || source.includes("asset.localhost");

describe("the platform configs", () => {
  // An editor checks a file against its $schema alone, and a platform file is
  // a patch: it lacks `identifier`, which the config schema requires.
  it("carry no $schema", () => {
    const names = readdirSync(resolve("src-tauri")).filter((name) => /^tauri\.\w+\.conf\.json$/.test(name));
    expect(names).toContain("tauri.linux.conf.json");
    expect(names.filter((name) => "$schema" in readJson(`src-tauri/${name}`))).toEqual([]);
  });
});

describe("the Linux bundle", () => {
  // "all" grows with the CLI (2.13 added pacman), and every Linux bundle but
  // the AppImage carries the GStreamer plugin for asset:// media.
  it("builds only the packages Glyph publishes", () => {
    expect(linux.bundle.targets).toEqual(["deb", "rpm", "appimage"]);
  });

  // A bundled GStreamer would put the plugin on the AppImage's own plugin path,
  // which the startup does not undo (`build_app` in src-tauri/src/lib.rs).
  it("bundles no GStreamer into the AppImage", () => {
    expect(linux.bundle.linux?.appimage?.bundleMediaFramework ?? false).toBe(false);
  });
});

describe.each(["csp", "devCsp"])("the %s", (key) => {
  // The page shows a local file, and an export asks the backend for its bytes
  // (`read_media_file`), which checks the grants.
  it("lists no asset source to fetch from", () => {
    expect(cspDirectives(shared.app.security[key])["connect-src"].filter(isAssetSource)).toEqual([]);
  });
});

describe("the Linux content security policy", () => {
  it("is the other platforms'", () => {
    expect(linux.app.security).toEqual(shared.app.security);
  });
});
