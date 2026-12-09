import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { expectConsole } from "@/test/consoleGuard";
import { driverRunning, killGroup, removeProfile } from "./appProcesses";

const gone = (pid: number) => {
  if (!existsSync(`/proc/${pid}`)) return true;
  const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  return stat.slice(stat.lastIndexOf(")") + 2).startsWith("Z");
};
const until = async (done: () => boolean) => {
  for (let tries = 0; tries < 50 && !done(); tries++) await new Promise((r) => setTimeout(r, 50));
  return done();
};
const started: number[] = [];
afterEach(() => {
  for (const pid of started.splice(0)) {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      // Already gone.
    }
  }
});

describe.skipIf(process.platform !== "linux")("the app's processes", () => {
  // A dead leader left the driver and the app running on port 4444 (review of #1130).
  it("ends the driver's group after its leader died, and leaves any other group alone", async () => {
    const leader = spawn("bash", ["-c", "(exec -a tauri-driver sleep 30) & echo $!; wait"], {
      detached: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    started.push(leader.pid as number);
    const member = await new Promise<number>((resolve) =>
      leader.stdout?.once("data", (data) => resolve(Number(String(data).trim()))),
    );
    // The subshell is still bash until it execs, which a busy runner can delay past the kill.
    expect(await until(() => driverRunning(leader.pid as number))).toBe(true);
    leader.kill("SIGKILL");
    expect(await until(() => gone(leader.pid as number))).toBe(true);
    expect(driverRunning(leader.pid as number)).toBe(true);
    await killGroup(leader.pid as number);
    expect(await until(() => gone(member))).toBe(true);

    const other = spawn("sleep", ["30"], { detached: true, stdio: "ignore" });
    started.push(other.pid as number);
    expect(driverRunning(other.pid as number)).toBe(false);
    await killGroup(other.pid as number);
    expect(gone(other.pid as number)).toBe(false);
  });

  // Only WebKitWebDriver survived a crashed tauri-driver, and one ignoring the
  // terminate signal outlived the kill (review of #1130).
  it("ends a group only the native driver is left in, and kills what ignores the terminate signal", async () => {
    const group = spawn("bash", ["-c", "trap '' TERM; exec -a WebKitWebDriver sleep 30"], {
      detached: true,
      stdio: "ignore",
    });
    started.push(group.pid as number);
    await until(() => driverRunning(group.pid as number));
    expect(driverRunning(group.pid as number)).toBe(true);
    await killGroup(group.pid as number, 300);
    expect(await until(() => gone(group.pid as number))).toBe(true);
  });

  // The smoke suite deleted its profile while the app was still writing into it (review of #1130).
  it("removes a profile only once no process runs with it", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "app-processes-"));
    writeFileSync(path.join(dir, "settings.json"), "{}");
    const app = spawn("sleep", ["0.5"], { env: { ...process.env, XDG_CONFIG_HOME: dir } });
    const began = Date.now();
    await removeProfile(dir);
    expect(gone(app.pid as number)).toBe(true);
    expect(Date.now() - began).toBeGreaterThan(300);
    expect(existsSync(dir)).toBe(false);

    // One still running with it when the wait ends is ended first, so it can neither
    // write into the removed profile nor hold the test runner's output open.
    expectConsole(/still running with/);
    const held = mkdtempSync(path.join(os.tmpdir(), "app-processes-"));
    const holder = spawn("sleep", ["30"], { env: { ...process.env, XDG_CONFIG_HOME: held } });
    started.push(holder.pid as number);
    await removeProfile(held, 300);
    expect(await until(() => gone(holder.pid as number))).toBe(true);
    expect(existsSync(held)).toBe(false);
  });
});
