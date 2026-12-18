import { beforeEach, describe, expect, it, vi } from "vitest";

const { addVirtualFileSystem, loadRobotoVfs } = vi.hoisted(() => ({
  addVirtualFileSystem: vi.fn(),
  loadRobotoVfs: vi.fn(),
}));
vi.mock("pdfmake/build/pdfmake", () => ({ default: { addVirtualFileSystem } }));
vi.mock("./pdfFonts", () => ({ loadRobotoVfs }));

const VFS = { "Roboto-Regular.ttf": "AQID" };

// The engine is a session singleton, so each test loads a fresh copy.
async function freshLoader() {
  vi.resetModules();
  return (await import("./pdfEngine")).loadPdfEngine;
}

beforeEach(() => {
  addVirtualFileSystem.mockReset();
  loadRobotoVfs.mockReset();
});

describe("loadPdfEngine", () => {
  it("reads and registers the fonts once for callers that overlap", async () => {
    loadRobotoVfs.mockResolvedValue(VFS);
    const loadPdfEngine = await freshLoader();

    const [first, second] = await Promise.all([loadPdfEngine(), loadPdfEngine()]);

    expect(first).toBe(second);
    expect(loadRobotoVfs).toHaveBeenCalledTimes(1);
    expect(addVirtualFileSystem).toHaveBeenCalledExactlyOnceWith(VFS);
  });

  it("tries again on the next export after the fonts failed to load", async () => {
    loadRobotoVfs.mockRejectedValueOnce(new Error("unreadable")).mockResolvedValue(VFS);
    const loadPdfEngine = await freshLoader();

    await expect(loadPdfEngine()).rejects.toThrow("unreadable");
    await expect(loadPdfEngine()).resolves.toBeDefined();
    expect(loadRobotoVfs).toHaveBeenCalledTimes(2);
    expect(addVirtualFileSystem).toHaveBeenCalledExactlyOnceWith(VFS);
  });

  it("tries again on the next export after registering the fonts threw", async () => {
    loadRobotoVfs.mockResolvedValue(VFS);
    addVirtualFileSystem.mockImplementationOnce(() => {
      throw new Error("bad font");
    });
    const loadPdfEngine = await freshLoader();

    await expect(loadPdfEngine()).rejects.toThrow("bad font");
    await expect(loadPdfEngine()).resolves.toBeDefined();
    expect(addVirtualFileSystem).toHaveBeenCalledTimes(2);
  });
});
