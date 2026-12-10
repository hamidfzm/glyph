import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearOwnState, parseState, runDir, sessionRefusal, stopRefusal } from "./driveState";

const made: string[] = [];
const scratch = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "drive-state-"));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("driver state", () => {
  // An interrupted start left an empty file that neither stop nor start could clear (review of #1130).
  it("reads an empty or partial state file as what it holds", () => {
    expect(parseState("")).toEqual({ driver: undefined, profile: undefined, session: undefined });
    expect(parseState('{"root":"/repo","driver":42,"profile":"/tmp/glyph-smoke-a"}')).toEqual({
      root: "/repo",
      driver: 42,
      profile: "/tmp/glyph-smoke-a",
      session: undefined,
    });
    // A truncated file left stop failing on the JSON and start saying "stop first".
    expect(parseState('{"driver":12')).toEqual({});
    expect(parseState("null")).toEqual({});
    expect(parseState('{"driver":"42","session":7}')).toEqual({
      driver: undefined,
      profile: undefined,
      session: undefined,
    });
  });

  // The driver is one per user, so an agent in one worktree could end another's session (review of #1130).
  it("leaves another checkout's running session alone, and clears a dead or own one", () => {
    const running = () => true;
    const theirs = { root: "/repo/.claude/worktrees/a", driver: 42 };
    expect(stopRefusal(theirs, "/repo/.claude/worktrees/b", running)).toContain(
      "started from /repo/.claude/worktrees/a",
    );
    expect(stopRefusal(theirs, "/repo/.claude/worktrees/b", running)).toContain("kill -- -42");
    expect(stopRefusal(theirs, "/repo/.claude/worktrees/a", running)).toBeUndefined();
    expect(stopRefusal(theirs, "/repo/.claude/worktrees/b", () => false)).toBeUndefined();
    expect(stopRefusal({ driver: 42 }, "/repo", running)).toBeUndefined();
    expect(stopRefusal({ root: "/elsewhere" }, "/repo", running)).toBeUndefined();
    // A session with no valid driver is still another checkout's to end (review of #1132).
    const corrupt = parseState(JSON.stringify({ root: "/elsewhere", driver: 0, session: "s" }));
    expect(stopRefusal(corrupt, "/repo", running)).toContain("started from /elsewhere");
    expect(stopRefusal(corrupt, "/repo", running)).toContain("delete glyph-drive.json");
  });

  // A group id of 0, 1 or below would have `stop` signal every process the user owns (review of #1130).
  it("reads a driver group of 1 or below as none", () => {
    for (const driver of [0, 1, -1, -42]) {
      expect(parseState(JSON.stringify({ driver })).driver).toBeUndefined();
    }
    expect(parseState('{"driver":2}').driver).toBe(2);
  });

  // `click`, `type` and the rest drove a session another checkout's agent started (review of #1130).
  it("leaves another checkout's session to it for every command but stop", () => {
    const theirs = { root: "/repo/.claude/worktrees/a", driver: 42, session: "s" };
    expect(sessionRefusal(theirs, "/repo/.claude/worktrees/b")).toContain(
      "started from /repo/.claude/worktrees/a",
    );
    expect(sessionRefusal(theirs, "/repo/.claude/worktrees/a")).toBeUndefined();
    expect(sessionRefusal({ session: "s" }, "/repo")).toBeUndefined();
  });

  // A failed start that had not yet recorded a driver deleted a newer start's state (review of #1130).
  it("removes the state file only while it is still its own", () => {
    const file = path.join(scratch(), "state.json");
    expect(parseState('{"root":"/repo","start":"a"}').start).toBe("a");
    writeFileSync(file, JSON.stringify({ root: "/repo", start: "b" }));
    clearOwnState(file, "a");
    expect(existsSync(file)).toBe(true);
    clearOwnState(file, "b");
    expect(existsSync(file)).toBe(false);
    clearOwnState(file, "b");
  });
});

// The driver runs on Linux only, and Windows has neither user ids nor these modes,
// so there these would fail the pre-commit hook (review of #1130).
describe.skipIf(process.platform !== "linux")("the driver's run folder", () => {
  // A missing runtime dir moved the state: start said "already running", stop "not running" (review of #1130).
  it("keeps its files in a folder only this user can write", () => {
    const tmp = scratch();
    vi.stubEnv("XDG_RUNTIME_DIR", scratch());
    const dir = runDir(tmp);
    vi.unstubAllEnvs();
    expect(path.dirname(dir)).toBe(tmp);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    chmodSync(dir, 0o777);
    expect(() => runDir(tmp)).toThrow("is not a folder only you can write");
  });

  it("refuses a planted file or link where its folder should be", () => {
    const tmp = scratch();
    mkdirSync(path.join(tmp, "elsewhere"));
    const planted = path.join(tmp, `glyph-drive-${process.getuid?.()}`);
    rmSync(planted, { force: true });
    symlinkSync(path.join(tmp, "elsewhere"), planted);
    expect(() => runDir(tmp)).toThrow();
  });
});
