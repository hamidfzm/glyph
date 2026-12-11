// @vitest-environment node
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectConsole } from "@/test/consoleGuard";

// Nothing here launches or ends a process: the driver's process, session and start calls are stand-ins.
const processes = vi.hoisted(() => ({
  driverRunning: vi.fn(() => true),
  killGroup: vi.fn(async () => {}),
  removeProfile: vi.fn(async () => {}),
}));
const harness = vi.hoisted(() => ({
  deleteSession: vi.fn(async () => {}),
  execute: vi.fn(),
  request: vi.fn(),
  waitFor: vi.fn((_what: string, attempt: () => Promise<unknown>) => attempt()),
}));
const starter = vi.hoisted(() => ({ startApp: vi.fn(async () => {}) }));
vi.mock("./appProcesses", () => processes);
vi.mock("./harness", () => harness);
vi.mock("./startApp", () => starter);

import { main, stop } from "./drive";
import { runDir } from "./driveState";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";

let tmp: string;
const stateFile = () => path.join(runDir(tmp), "glyph-drive.json");
const record = (state: object) => writeFileSync(stateFile(), JSON.stringify(state));

beforeEach(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), "drive-"));
  vi.stubEnv("TMPDIR", tmp);
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  process.exitCode = undefined;
  rmSync(tmp, { recursive: true, force: true });
});

// drive.ts ran its command on import and had no unit test (review of #1130).
describe.skipIf(process.platform !== "linux")("the driver command", () => {
  it("prints its usage for no command, and fails on an unknown one", async () => {
    await main([]);
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining("start [file ...]"));
    expect(process.exitCode).toBeUndefined();
    expectConsole(/start \[file \.\.\.\]/);
    await main(["fly"]);
    expect(process.exitCode).toBe(1);
    expect(starter.startApp).not.toHaveBeenCalled();
  });

  it("hands start its documents, and asks for a start before any other command", async () => {
    await main(["start", "a.md", "b.md"]);
    expect(starter.startApp).toHaveBeenCalledWith(
      ["a.md", "b.md"],
      expect.objectContaining({ state: stateFile() }),
      ROOT,
    );
    await expect(main(["click", "#x"])).rejects.toThrow("Glyph is not running");
  });

  it("clicks in its own session", async () => {
    record({ root: ROOT, driver: 42, session: "s1" });
    harness.request.mockResolvedValueOnce({ [ELEMENT]: "e1" }).mockResolvedValueOnce(null);
    await main(["click", "#open"]);
    expect(harness.request).toHaveBeenLastCalledWith("POST", "/session/s1/element/e1/click", {});
  });

  // Commands other than start and stop drove a session another checkout started (review of #1130).
  it("refuses to drive a session another checkout started", async () => {
    record({ root: "/elsewhere/glyph", driver: 42, session: "s1" });
    await expect(main(["click", "#open"])).rejects.toThrow("started from /elsewhere/glyph");
    for (const command of [
      ["type", "#x", "a"],
      ["keys", "Escape"],
      ["text"],
      ["eval", "return 1"],
      ["shot", "a.png"],
    ]) {
      await expect(main(command)).rejects.toThrow("started from /elsewhere/glyph");
    }
    expect(harness.request).not.toHaveBeenCalled();
  });
});

describe.skipIf(process.platform !== "linux")("the driver's stop", () => {
  it("ends its session, the driver's group and the profile, and clears the state", async () => {
    const profile = path.join(os.tmpdir(), "glyph-smoke-run");
    record({ root: ROOT, driver: 42, profile, session: "s1" });
    await stop(stateFile());
    expect(harness.deleteSession).toHaveBeenCalledWith("s1");
    expect(processes.killGroup).toHaveBeenCalledWith(42, profile);
    expect(processes.removeProfile).toHaveBeenCalledWith(profile);
    expect(existsSync(stateFile())).toBe(false);
  });

  it("still ends the group and clears the state when the session is already gone", async () => {
    record({ root: ROOT, driver: 42, session: "s1" });
    harness.deleteSession.mockRejectedValueOnce(new Error("no such session"));
    await stop(stateFile());
    expect(processes.killGroup).toHaveBeenCalledWith(42, undefined);
    expect(processes.removeProfile).not.toHaveBeenCalled();
    expect(existsSync(stateFile())).toBe(false);
  });

  it("leaves another checkout's running session alone", async () => {
    record({ root: "/elsewhere/glyph", driver: 42, session: "s1" });
    await expect(stop(stateFile())).rejects.toThrow("kill -- -42");
    expect(harness.deleteSession).not.toHaveBeenCalled();
    expect(processes.killGroup).not.toHaveBeenCalled();
    expect(existsSync(stateFile())).toBe(true);
  });
});

// Run as a command, with the same guard the proof scripts got (review of #1132).
describe.skipIf(process.platform !== "linux")("the driver run as a command", () => {
  const script = fileURLToPath(new URL("./drive.ts", import.meta.url));
  const run = (target: string) =>
    spawnSync(process.execPath, [target, "fly"], { encoding: "utf8" });

  it("runs its command directly and through a symlink", () => {
    const link = path.join(tmp, "drive.ts");
    symlinkSync(script, link);
    for (const target of [script, link]) {
      const result = run(target);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("start [file ...]");
    }
  });
});
