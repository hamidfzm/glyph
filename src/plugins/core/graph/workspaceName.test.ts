import { describe, expect, it } from "vitest";
import { workspaceName } from "./workspaceName";

describe("workspaceName", () => {
  it("names the last folder of a POSIX root", () => {
    expect(workspaceName("/home/me/Notes")).toBe("Notes");
  });

  it("names the last folder of a Windows root", () => {
    expect(workspaceName("C:\\Users\\me\\Notes")).toBe("Notes");
  });

  it("ignores a trailing separator", () => {
    expect(workspaceName("/home/me/Notes/")).toBe("Notes");
    expect(workspaceName("C:\\Users\\me\\Notes\\")).toBe("Notes");
  });

  it("falls back to the root itself when it has no folder name", () => {
    expect(workspaceName("/")).toBe("/");
  });

  it("is empty without a workspace", () => {
    expect(workspaceName(null)).toBe("");
  });
});
