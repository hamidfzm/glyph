import { describe, expect, it } from "vitest";
import { codeLanguageLabel, fenceLanguage } from "./codeLanguage";

describe("codeLanguageLabel", () => {
  it.each([
    ["go", "Go"],
    ["rust", "Rust"],
    ["ts", "TypeScript"],
    ["TypeScript", "TypeScript"],
    ["json", "JSON"],
    ["cpp", "C++"],
    ["x-custom", "X-custom"],
    ["constructor", "Constructor"],
    ["__proto__", "__proto__"],
  ])("names %s as %s", (tag, label) => {
    expect(codeLanguageLabel(tag)).toBe(label);
  });
});

describe("fenceLanguage", () => {
  it.each([
    ["language-go", "go"],
    ["hljs language-objective-c", "objective-c"],
    ["hljs", undefined],
    [undefined, undefined],
  ])("reads %s as %s", (className, tag) => {
    expect(fenceLanguage(className)).toBe(tag);
  });
});
