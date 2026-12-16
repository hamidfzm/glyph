import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The Linux media guard is a bundle resource (src-tauri/tauri.linux.conf.json)
// that the app looks for in ../lib/<productName> from its binary. The .deb,
// .rpm and AppImage get it from the bundler, and the AUR package and the snap
// unpack the .deb whole. The recipes below pick files out of the .deb by path,
// so each has to name the guard's, or that channel ships without it.

// A Windows checkout may have the recipes with CRLF line ends.
const read = (file) =>
  readFileSync(path.join(import.meta.dirname, "..", file), "utf8").replaceAll("\r\n", "\n");

const { productName } = JSON.parse(read("src-tauri/tauri.conf.json"));
const resources = Object.values(JSON.parse(read("src-tauri/tauri.linux.conf.json")).bundle.resources);
const resource = resources.find((target) => target.endsWith(".so"));
const guard = `usr/lib/${productName}/${resource}`;

// `file` and every directory above it, shortest first.
const ancestry = (file) => file.split("/").map((_, i, parts) => parts.slice(0, i + 1).join("/"));
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const globToRegExp = (glob) => new RegExp(`^${escape(glob).replaceAll("\\*", "[^/]*")}$`);

describe("Linux media guard", () => {
  it("is bundled as a shared object", () => {
    expect(resource).toMatch(/^[\w-]+\/[\w.-]+\.so$/);
  });

  // dh_install copies each match of the left-hand glob into the right-hand
  // directory under its own name, directories whole.
  it("is installed by the PPA package", () => {
    const lines = read("ppa/debian/install").trim().split("\n").map((line) => line.split(/\s+/));
    const carried = ancestry(guard).some((entry) =>
      lines.some(
        ([from, to]) =>
          globToRegExp(from).test(entry) && `${to}/${entry.split("/").pop()}` === entry,
      ),
    );
    expect(carried).toBe(true);
  });

  it("is installed by the Flatpak beside the binary's ../lib", () => {
    const manifest = read("flatpak/com.hamidfzm.glyph.yml");
    const binary = manifest.match(/install -Dm755 usr\/bin\/glyph (\S+)\/bin\/glyph$/m)?.[1];
    expect(binary).toBe("/app");
    expect(manifest).toMatch(
      new RegExp(`install -Dm644 ${escape(guard)} ${escape(`${binary}/lib/${productName}/${resource}`)}$`, "m"),
    );
  });

  it("is installed by the Homebrew formula beside the binary's ../lib", () => {
    const formula = read("homebrew/glyph-formula.rb.template");
    const installs = Object.fromEntries(
      [...formula.matchAll(/^\s*(\w+)\.install Dir\["usr\/(\w+)\/\*"\]$/gm)].map(([, to, from]) => [
        from,
        to,
      ]),
    );
    expect(installs).toMatchObject({ bin: "bin", lib: "lib" });
  });
});
