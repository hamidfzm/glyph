import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { documentImageUrl } from "./documentImages";

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string) => `asset://${path}`,
  invoke: vi.fn(async () => undefined),
}));

const granted = () => vi.mocked(invoke).mock.calls.map(([, args]) => args);

beforeEach(() => {
  vi.mocked(invoke).mockReset().mockResolvedValue(undefined);
});

describe("documentImageUrl", () => {
  it("resolves an image from the document's folder, inside the workspace", async () => {
    const url = await documentImageUrl("../img/a.png", "/ws/boards/b.canvas", "/ws");
    expect(url).toBe("asset:///ws/img/a.png");
    // The workspace is in the asset scope already.
    expect(granted()).toEqual([]);
  });

  it.each([
    ["a file that is no image", "notes.md"],
    ["an image outside the workspace", "../../secret/a.png"],
  ])("answers null for %s", async (_, path) => {
    expect(await documentImageUrl(path, "/ws/boards/b.canvas", "/ws")).toBeNull();
    expect(granted()).toEqual([]);
  });

  it("takes the path as a file name, not a percent-encoded URL", async () => {
    const url = await documentImageUrl("my%20pic.png", "/ws/b.canvas", "/ws");
    expect(url).toBe("asset:///ws/my%20pic.png");
  });

  it("has the backend allow an image beside a loose document first", async () => {
    let allow = () => {};
    vi.mocked(invoke).mockReturnValue(new Promise<void>((resolve) => (allow = resolve)));
    const answered = vi.fn();
    const url = documentImageUrl("a.png", "/docs/b.canvas", null);
    void url.then(answered);
    await Promise.resolve();
    expect(granted()).toEqual([{ path: "/docs/a.png" }]);
    expect(answered).not.toHaveBeenCalled();
    allow();
    expect(await url).toBe("asset:///docs/a.png");
  });

  it("still answers when the backend refuses, so the card shows a broken image", async () => {
    vi.mocked(invoke).mockRejectedValue("refused");
    expect(await documentImageUrl("no.png", "/docs/b.canvas", "/elsewhere")).toBe(
      "asset:///docs/no.png",
    );
  });
});
