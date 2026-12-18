import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Vitest does not process CSS, so the stylesheets are read from disk.
const read = (file: string) => readFileSync(path.join(process.cwd(), "src/styles", file), "utf-8");

type Tokens = Map<string, string>;

/** The custom properties set by every top-level rule with exactly this selector. */
function tokensOf(css: string, selector: string): Tokens {
  const found: Tokens = new Map();
  for (const [, name, body] of css.matchAll(/^([^\s{}@][^{}\n]*?)\s*\{([^}]*)\}/gm)) {
    if (name !== selector) continue;
    for (const [, property, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      found.set(property, value.trim());
    }
  }
  return found;
}

const app = read("app.css");
const derived = read("tokens.css");
const light: Tokens = new Map([...tokensOf(app, ":root"), ...tokensOf(derived, ":root")]);
const dark: Tokens = new Map([
  ...light,
  ...tokensOf(app, ".dark"),
  ...tokensOf(derived, ":root.dark"),
]);

type Rgb = [number, number, number];

const over = (top: Rgb, share: number, under: Rgb) =>
  under.map((c, i) => top[i] * share + c * (1 - share)) as Rgb;

/** A token's color, following `var()` and laying a translucent one (a `color-mix()` with transparent, an `rgba()`) over `under`. */
function color(tokens: Tokens, token: string, under?: Rgb): Rgb {
  const value = tokens.get(token) ?? "";
  const alias = value.match(/^var\((--[\w-]+)\)$/);
  if (alias) return color(tokens, alias[1], under);
  const tint = value.match(/^color-mix\(in srgb, var\((--[\w-]+)\) ([\d.]+)%, transparent\)$/);
  if (tint && under) return over(color(tokens, tint[1]), Number(tint[2]) / 100, under);
  const rgba = value.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/);
  if (rgba && under) return over(rgba.slice(1, 4).map(Number) as Rgb, Number(rgba[4]), under);
  const hex = value.match(/^#([\da-f]{6})$/i);
  if (!hex) throw new Error(`${token} is not a color this test can read: "${value}"`);
  return [0, 2, 4].map((i) => Number.parseInt(hex[1].slice(i, i + 2), 16)) as Rgb;
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

const SURFACES = ["--color-surface", "--color-surface-secondary", "--color-surface-tertiary"];
const TEXT = [
  "--color-text-primary",
  "--color-text-secondary",
  "--color-text-tertiary",
  "--color-accent",
];
const ALERTS = [
  "--color-alert-note",
  "--color-alert-tip",
  "--color-alert-important",
  "--color-alert-warning",
  "--color-alert-caution",
  "--color-error",
];
const AA = 4.5;

describe.each([
  ["light", light],
  ["dark", dark],
])("default %s theme", (_theme, tokens) => {
  it.each(TEXT.flatMap((text) => SURFACES.map((surface) => [text, surface])))(
    "%s reads on %s",
    (text, surface) => {
      expect(contrast(color(tokens, text), color(tokens, surface))).toBeGreaterThanOrEqual(AA);
    },
  );

  it.each(ALERTS)("%s reads on the page", (text) => {
    expect(contrast(color(tokens, text), color(tokens, "--color-surface"))).toBeGreaterThanOrEqual(
      AA,
    );
  });

  it.each(["--glyph-accent-fill", "--glyph-accent-fill-hover"])("text reads on %s", (fill) => {
    expect(
      contrast(color(tokens, "--glyph-on-accent"), color(tokens, fill)),
    ).toBeGreaterThanOrEqual(AA);
  });

  // A selected row sits on the sidebar, or on the material of a palette or modal over the page.
  const grounds = {
    sidebar: color(tokens, "--color-surface-secondary"),
    material: color(tokens, "--glyph-material-bg", color(tokens, "--color-surface")),
  };
  it.each(
    ["--color-text-primary", "--color-text-secondary", "--color-accent"].flatMap((text) =>
      Object.keys(grounds).map((ground) => [text, ground] as [string, keyof typeof grounds]),
    ),
  )("%s reads on a selected row over the %s", (text, ground) => {
    const row = color(tokens, "--glyph-accent-soft", grounds[ground]);
    expect(contrast(color(tokens, text), row)).toBeGreaterThanOrEqual(AA);
  });
});
