// node --test resolves no @/ alias, so the app's modules are found by path.
const sandboxModule = (name: string) =>
  import(new URL(`../../lib/plugins/sandbox/${name}.ts`, import.meta.url).href);

/** The sandbox modules the built-app smoke runs in the app's page, loaded by Node itself. */
export async function loadSandboxModules() {
  const { buildSandboxFrame, spawnInFrame } = (await sandboxModule(
    "frame",
  )) as typeof import("@/lib/plugins/sandbox/frame");
  const { buildWorkerBootstrap } = (await sandboxModule(
    "bootstrap",
  )) as typeof import("@/lib/plugins/sandbox/bootstrap");
  return { buildSandboxFrame, spawnInFrame, buildWorkerBootstrap };
}
