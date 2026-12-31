import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UPDATE_CHANNELS } from "./updateChannels";
import { checkForUpdate } from "./updateCheck";

beforeEach(() => {
  vi.mocked(getVersion).mockResolvedValue("0.28.0");
});

describe("checkForUpdate", () => {
  it("offers the version the install channel has, with that channel's route to it", async () => {
    vi.mocked(invoke).mockResolvedValue({ channel: "chocolatey", version: "0.29.0" });

    expect(await checkForUpdate()).toEqual({
      status: "available",
      latestVersion: "0.29.0",
      currentVersion: "0.28.0",
      channel: UPDATE_CHANNELS.chocolatey,
    });
    expect(invoke).toHaveBeenCalledWith("latest_release");
  });

  it("offers nothing while the channel still serves the running version", async () => {
    vi.mocked(invoke).mockResolvedValue({ channel: "chocolatey", version: "0.28.0" });

    expect(await checkForUpdate()).toEqual({
      status: "current",
      channel: UPDATE_CHANNELS.chocolatey,
    });
  });

  it("reports an error, and asks nowhere else, when the channel cannot be read", async () => {
    vi.mocked(globalThis.fetch).mockClear();
    vi.mocked(invoke).mockRejectedValue("download failed: 503 Service Unavailable");

    expect(await checkForUpdate()).toEqual({ status: "error" });
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
