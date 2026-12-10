import { createServer } from "node:net";
import { describe, expect, it } from "vitest";
import { ensurePortFree } from "./driverHost";

describe("driver host", () => {
  // The smoke suite's status probe reached a `drive.ts` session's driver on 4444 (review of #1130).
  it("refuses a port something listens on, and allows it once closed", async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as { port: number };
    await expect(ensurePortFree(port)).rejects.toThrow(`Something already listens on port ${port}`);
    await new Promise((resolve) => server.close(resolve));
    await expect(ensurePortFree(port)).resolves.toBeUndefined();
  });
});
