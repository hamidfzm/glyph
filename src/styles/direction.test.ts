import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const DIR = path.join(process.cwd(), "src/styles");

// An element's logical sides follow its own direction, not its row's, so an auto
// margin meant to push it to the row's end pushes the wrong way in Persian.
it("gives no rule both a direction and a logical margin", () => {
  const sheets = readdirSync(DIR).filter((file) => file.endsWith(".css"));
  const mixed = sheets.flatMap((file) => {
    const css = readFileSync(path.join(DIR, file), "utf-8").replace(/\/\*[\s\S]*?\*\//g, "");
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , body]) => /(?:^|[\s;])direction:/.test(body) && /margin-inline/.test(body))
      .map(([, selector]) => `${file}: ${selector.trim()}`);
  });
  expect(mixed).toEqual([]);
});
