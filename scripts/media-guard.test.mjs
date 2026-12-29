import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The Linux media guard is a bundle resource (src-tauri/tauri.linux.conf.json)
// that the app looks for in ../lib/<productName> from its binary. The .deb,
// .rpm and AppImage get it from the bundler, and the AUR package and the snap
// unpack the .deb whole. The recipes below pick files out of the .deb by path,
// so each has to name the guard's, or that channel ships without it, and
// nothing else outside usr/bin and usr/share: Tauri's asset:// GStreamer
// plugin, which reads files no grant covers, sits beside the guard.

// A Windows checkout may have the recipes with CRLF line ends.
const read = (file) =>
  readFileSync(path.join(import.meta.dirname, "..", file), "utf8").replaceAll("\r\n", "\n");

const { productName } = JSON.parse(read("src-tauri/tauri.conf.json"));
const linux = JSON.parse(read("src-tauri/tauri.linux.conf.json"));
const resource = Object.values(linux.bundle.resources).find((target) => target.endsWith(".so"));
const guard = `usr/lib/${productName}/${resource}`;
const guardDir = path.posix.dirname(guard);
// The lines, comments aside, that name anything in usr but usr/bin and usr/share.
const extras = (recipe) =>
  recipe.split("\n").filter((line) => /^[^#]*\busr\b(?!\/(bin|share)\b)/.test(line)).map((line) => line.trim());

describe("Linux media guard", () => {
  it("is bundled as a shared object", () => {
    expect(resource).toMatch(/^[\w-]+\/[\w.-]+\.so$/);
  });

  it("is all the PPA package takes outside usr/bin and usr/share", () => {
    expect(extras(read("ppa/debian/install"))).toEqual([`${guardDir}/* ${guardDir}`]);
  });

  it("is all the Flatpak takes outside usr/bin and usr/share, put in the binary's ../lib", () => {
    const manifest = read("flatpak/com.hamidfzm.glyph.yml");
    expect(manifest).toContain("- install -Dm755 usr/bin/glyph /app/bin/glyph\n");
    expect(extras(manifest)).toEqual([`- install -Dm644 ${guard} /app/lib/${productName}/${resource}`]);
  });

  it("is all the Homebrew formula takes outside usr/bin and usr/share, put in the binary's ../lib", () => {
    const formula = read("homebrew/glyph-formula.rb.template");
    expect(formula).toContain('bin.install Dir["usr/bin/*"]');
    expect(extras(formula)).toEqual([`(lib/"${productName}").install "${guardDir}"`]);
  });

  // A window built without it starts web processes that follow a redirect to a
  // local file. A test module opens with #[cfg(test)] and ends its file.
  it("is given to every window the app builds", () => {
    const code = readdirSync(path.join(import.meta.dirname, "../src-tauri/src"), { recursive: true })
      .filter((file) => file.endsWith(".rs") && path.basename(file) !== "tests.rs")
      .map((file) => read(path.join("src-tauri/src", file)).split(/^#\[cfg\(.*\btest\b.*\)\]\nmod \w+ \{$/m)[0])
      .join("\n");
    const built = code.match(/\bWebview(Window)?(Builder)?(::<[^(]*>)?::(new|from_config|builder)\(/g);
    expect(built?.length).toBeGreaterThan(0);
    expect(code.match(/\bmedia_guard::guard\(/g)).toHaveLength(built.length);
    expect(code).toContain("builder.extensions_path(dir)");
    // Tauri builds a configured window itself, without the guard, unless told
    // not to, and a list in the Linux config would replace this one.
    const configured = JSON.parse(read("src-tauri/tauri.conf.json")).app.windows;
    expect(configured.map(({ create }) => create)).toEqual([false]);
    expect(linux.app?.windows).toBeUndefined();
  });
});
