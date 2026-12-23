// Stands in for @/lib/plugins/sandbox/frame where a test needs a sandboxed
// plugin's load to fail: jsdom would append the frame and never run it, so
// the load would neither finish nor fail.
//
//   vi.mock("@/lib/plugins/sandbox/frame", () => import("@/test/sandboxFrameUnavailable"));

export const buildSandboxFrame = (): string => "";

export function spawnInFrame(): never {
  throw new Error("no sandbox frame in this test");
}
