import { describe, expect, it } from "vitest";
import { shortLead } from "./workspaceSearch";

describe("shortLead", () => {
  it("keeps a short lead, without its indentation", () => {
    expect(shortLead("   - see the ")).toBe("- see the ");
    expect(shortLead("")).toBe("");
  });

  it("cuts a long lead at a word, keeping the end that touches the match", () => {
    expect(shortLead("a sentence that goes on for quite a while ")).toBe("…quite a while ");
  });

  it("cuts inside a word that is longer than the room there is", () => {
    expect(shortLead("x".repeat(40))).toBe(`…${"x".repeat(18)}`);
    expect(shortLead(`${"x".repeat(40)} `)).toBe(`…${"x".repeat(17)} `);
  });

  it("never splits a character in two", () => {
    expect(shortLead("😀".repeat(30))).toBe(`…${"😀".repeat(18)}`);
  });
});
