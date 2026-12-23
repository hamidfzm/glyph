// @vitest-environment node
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";

// Vitest resolves an import without its extension and Node does not, and a
// failing built-app smoke is only a warning on a pull request.
it("loads the built-app smoke's sandbox modules under plain Node", async () => {
  const helper = new URL("./sandboxModules.ts", import.meta.url).href;
  const script = `const { loadSandboxModules } = await import(${JSON.stringify(helper)});
    console.log(Object.keys(await loadSandboxModules()).join());`;
  const { stdout } = await promisify(execFile)(process.execPath, [
    "--input-type=module",
    "--eval",
    script,
  ]);
  expect(stdout.trim()).toBe("buildSandboxFrame,spawnInFrame,buildWorkerBootstrap");
}, 30_000);
