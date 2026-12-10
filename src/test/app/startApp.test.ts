// @vitest-environment node
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Nothing here launches or ends a process: the spawn, the driver's requests and the group kill are stand-ins.
const launched = vi.hoisted(() => ({ spawn: vi.fn() }));
const processes = vi.hoisted(() => ({
  killGroup: vi.fn(async () => {}),
  removeProfile: vi.fn(async () => {}),
}));
const host = vi.hoisted(() => ({
  binary: vi.fn(() => "/repo/src-tauri/target/release/glyph"),
  ensurePortFree: vi.fn(async () => {}),
}));
const harness = vi.hoisted(() => ({
  appEnv: vi.fn(() => ({})),
  appProfile: vi.fn(() => "/tmp/glyph-smoke-run"),
  DRIVER_URL: "http://127.0.0.1:4444",
  execute: vi.fn(async () => true),
  newSession: vi.fn(async () => "s1"),
  request: vi.fn(async () => ({ ready: true })),
  waitFor: vi.fn((_what: string, attempt: () => Promise<unknown>) => attempt()),
}));
vi.mock("node:child_process", () => launched);
vi.mock("./appProcesses", async (original) => ({ ...(await original<object>()), ...processes }));
vi.mock("./driverHost", () => host);
vi.mock("./harness", () => harness);
vi.mock("./hiddenDisplay", () => ({ hiddenDisplayEnv: (env: object) => env }));

import { environHolds } from "./appProcesses";
import { startApp } from "./startApp";

const DRIVER = 4242;
let dir: string;
const files = () => ({
  state: path.join(dir, "glyph-drive.json"),
  log: path.join(dir, "glyph-drive.log"),
});
const saved = () => JSON.parse(readFileSync(files().state, "utf8"));

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "start-app-"));
  launched.spawn.mockImplementation(() =>
    Object.assign(new EventEmitter(), { pid: DRIVER, unref: () => {} }),
  );
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

// startApp.ts had no unit test, and a stop during a start was never tried (review of #1130).
describe("starting the app for the driver", () => {
  it("records its checkout, driver, profile and session", async () => {
    await startApp(["notes.md"], files(), "/repo");
    expect(saved()).toMatchObject({
      root: "/repo",
      driver: DRIVER,
      profile: "/tmp/glyph-smoke-run",
      session: "s1",
    });
    expect(harness.newSession).toHaveBeenCalledWith(expect.any(String), [path.resolve("notes.md")]);
    // Its temp folder is in the profile, through a variable removeProfile reads (review of #1132).
    const { TMPDIR } = launched.spawn.mock.calls[0][2].env;
    expect(environHolds(`TMPDIR=${TMPDIR}`, "/tmp/glyph-smoke-run")).toBe(true);
    expect(processes.killGroup).not.toHaveBeenCalled();
  });

  it("refuses a second start while the first one's state is there", async () => {
    writeFileSync(files().state, '{"root":"/repo","start":"first"}');
    await expect(startApp([], files(), "/repo")).rejects.toThrow("already running");
    expect(saved()).toEqual({ root: "/repo", start: "first" });
    expect(launched.spawn).not.toHaveBeenCalled();
  });

  it("ends what a failed start launched and clears its state", async () => {
    harness.newSession.mockRejectedValueOnce(new Error("no window"));
    await expect(startApp([], files(), "/repo")).rejects.toThrow("no window");
    expect(processes.killGroup).toHaveBeenCalledWith(DRIVER, "/tmp/glyph-smoke-run");
    expect(processes.removeProfile).toHaveBeenCalledWith("/tmp/glyph-smoke-run");
    expect(existsSync(files().state)).toBe(false);
  });

  it("gives way to a stop that comes after the driver is recorded", async () => {
    let opened = (_session: string) => {};
    harness.newSession.mockImplementationOnce(
      () => new Promise<string>((resolve) => (opened = resolve)),
    );
    const starting = startApp([], files(), "/repo");
    await vi.waitFor(() => expect(harness.newSession).toHaveBeenCalled());
    expect(saved()).toMatchObject({ driver: DRIVER });
    rmSync(files().state);
    opened("s1");
    await expect(starting).rejects.toThrow("stopped while it started");
    expect(existsSync(files().state)).toBe(false);
    expect(processes.killGroup).toHaveBeenCalledWith(DRIVER, "/tmp/glyph-smoke-run");
  });

  // A newer start that took the state in between keeps it, and only this start's driver is ended (review of #1132).
  it("leaves a newer start's state alone when it gives way", async () => {
    let opened = (_session: string) => {};
    harness.newSession.mockImplementationOnce(
      () => new Promise<string>((resolve) => (opened = resolve)),
    );
    const starting = startApp([], files(), "/repo");
    await vi.waitFor(() => expect(harness.newSession).toHaveBeenCalled());
    const newer = { root: "/repo", start: "newer", driver: 9000 };
    writeFileSync(files().state, JSON.stringify(newer));
    opened("s1");
    await expect(starting).rejects.toThrow("stopped while it started");
    expect(saved()).toEqual(newer);
    expect(processes.killGroup.mock.calls).toEqual([[DRIVER, "/tmp/glyph-smoke-run"]]);
  });

  // The start's next record brought the state back, so the app it launched ran on with nothing to stop it.
  it("gives way to a stop that comes while it starts", async () => {
    let portChecked = () => {};
    host.ensurePortFree.mockImplementationOnce(
      () => new Promise<void>((resolve) => (portChecked = resolve)),
    );
    const starting = startApp([], files(), "/repo");
    await vi.waitFor(() => expect(host.ensurePortFree).toHaveBeenCalled());
    // What `stop` does with a state that names no driver yet.
    rmSync(files().state);
    portChecked();
    await expect(starting).rejects.toThrow("stopped while it started");
    expect(existsSync(files().state)).toBe(false);
    expect(processes.killGroup).toHaveBeenCalledWith(DRIVER, "/tmp/glyph-smoke-run");
    expect(processes.removeProfile).toHaveBeenCalledWith("/tmp/glyph-smoke-run");
  });
});
