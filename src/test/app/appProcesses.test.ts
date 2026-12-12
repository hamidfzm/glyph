// @vitest-environment node
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { expectConsole } from "@/test/consoleGuard";
import { driverRunning, environHolds, killGroup, removeProfile } from "./appProcesses";
import { PROFILE_PREFIX } from "./appProfile";
import { appEnv, appProfile } from "./harness";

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
const profiles: string[] = [];
const profile = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), PROFILE_PREFIX));
  profiles.push(dir);
  return dir;
};
afterEach(() => {
  for (const pid of started.splice(0)) {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      // Already gone.
    }
  }
  for (const dir of profiles.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("a process's link to a profile", () => {
  // A shell that only cd'd into the profile was force-killed with it (review of #1130).
  it("is only through a variable the harness sets, never PWD or OLDPWD", () => {
    const dir = "/tmp/glyph-smoke-abc";
    const environ = (...entries: string[]) => ["HOME=/home/u", ...entries].join("\0");
    expect(environHolds(environ(`PWD=${dir}`, `OLDPWD=${dir}/data`), dir)).toBe(false);
    expect(environHolds(environ(`SOMETHING=${dir}`), dir)).toBe(false);
    for (const name of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "TMPDIR"]) {
      expect(environHolds(environ(`${name}=${dir}/${name.toLowerCase()}`), dir)).toBe(true);
    }
    expect(environHolds(environ(`TMPDIR=${dir}`), dir)).toBe(true);
    expect(environHolds(environ(`TMPDIR=${dir}x`), dir)).toBe(false);
  });

  // A variable the launch renamed would leave its app running past the profile (review of #1132).
  // Not on Windows: environHolds matches the POSIX paths of /proc, and the profile's path there is not one.
  it.skipIf(process.platform === "win32")(
    "is through every variable the harness points at its profile",
    () => {
      const env = appEnv();
      const dir = appProfile();
      profiles.push(dir);
      const pointing = Object.entries(env).filter(([, value]) => value?.startsWith(dir));
      expect(pointing.map(([name]) => name).sort()).toEqual([
        "XDG_CACHE_HOME",
        "XDG_CONFIG_HOME",
        "XDG_DATA_HOME",
      ]);
      for (const [name, value] of pointing)
        expect(environHolds(`${name}=${value}`, dir)).toBe(true);
    },
  );
});

describe.skipIf(process.platform !== "linux")("the app's processes", () => {
  // A dead leader left the driver and the app running on port 4444 (review of #1130).
  it("ends the driver's group after its leader died, and leaves any other group alone", async () => {
    const run = profile();
    const leader = spawn("bash", ["-c", "(exec -a tauri-driver sleep 30) & echo $!; wait"], {
      detached: true,
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, TMPDIR: run },
    });
    started.push(leader.pid as number);
    const member = await new Promise<number>((resolve) =>
      leader.stdout?.once("data", (data) => resolve(Number(String(data).trim()))),
    );
    // The subshell is still bash until it execs, which a busy runner can delay past the kill.
    expect(await until(() => driverRunning(leader.pid as number, run))).toBe(true);
    leader.kill("SIGKILL");
    expect(await until(() => gone(leader.pid as number))).toBe(true);
    expect(driverRunning(leader.pid as number, run)).toBe(true);
    await killGroup(leader.pid as number, run);
    expect(await until(() => gone(member))).toBe(true);

    const other = spawn("sleep", ["30"], {
      detached: true,
      stdio: "ignore",
      env: { ...process.env, TMPDIR: run },
    });
    started.push(other.pid as number);
    expect(driverRunning(other.pid as number, run)).toBe(false);
    await killGroup(other.pid as number, run);
    expect(gone(other.pid as number)).toBe(false);

    // A reused pid running a driver, or the user's own Glyph, carries no profile of this run (review of #1130).
    const reused = spawn("bash", ["-c", "exec -a glyph sleep 30"], {
      detached: true,
      stdio: "ignore",
    });
    started.push(reused.pid as number);
    await until(() => readFileSync(`/proc/${reused.pid}/cmdline`, "utf8").startsWith("glyph"));
    expect(driverRunning(reused.pid as number, run)).toBe(false);
    expect(driverRunning(reused.pid as number, undefined)).toBe(false);
    await killGroup(reused.pid as number, run);
    expect(gone(reused.pid as number)).toBe(false);
  });

  // Only WebKitWebDriver survived a crashed tauri-driver, and one ignoring the
  // terminate signal outlived the kill (review of #1130).
  it("ends a group only the native driver is left in, and kills what ignores the terminate signal", async () => {
    const run = profile();
    const group = spawn("bash", ["-c", "trap '' TERM; exec -a WebKitWebDriver sleep 30"], {
      detached: true,
      stdio: "ignore",
      env: { ...process.env, TMPDIR: run },
    });
    started.push(group.pid as number);
    await until(() => driverRunning(group.pid as number, run));
    expect(driverRunning(group.pid as number, run)).toBe(true);
    await killGroup(group.pid as number, run, 300);
    expect(await until(() => gone(group.pid as number))).toBe(true);
  });

  // The smoke suite deleted its profile while the app was still writing into it (review of #1130).
  it("removes a profile only once no process runs with it", async () => {
    const dir = profile();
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
    const held = profile();
    const holder = spawn("sleep", ["30"], { env: { ...process.env, XDG_CONFIG_HOME: held } });
    started.push(holder.pid as number);
    // A path that only starts with the profile's name is another folder (review of #1130).
    const neighbor = spawn("sleep", ["30"], {
      detached: true,
      env: { ...process.env, XDG_CONFIG_HOME: `${held}x` },
    });
    started.push(neighbor.pid as number);
    // A shell that only cd'd into the profile carries it in PWD and OLDPWD, which the harness never sets (review of #1132).
    const shell = spawn("sleep", ["30"], {
      detached: true,
      cwd: held,
      env: { ...process.env, PWD: held, OLDPWD: `${held}/data` },
    });
    started.push(shell.pid as number);
    await removeProfile(held, 300);
    expect(await until(() => gone(holder.pid as number))).toBe(true);
    expect(gone(neighbor.pid as number)).toBe(false);
    expect(gone(shell.pid as number)).toBe(false);
    expect(existsSync(held)).toBe(false);
  });

  // Nothing but a profile the harness made is removed, so an empty or wrong path ends no process.
  it("refuses to remove a folder the harness did not make", async () => {
    for (const dir of ["", os.tmpdir(), path.join(os.tmpdir(), "other"), `${PROFILE_PREFIX}x`]) {
      await expect(removeProfile(dir, 0)).rejects.toThrow("not a profile the harness made");
    }
  });
});
