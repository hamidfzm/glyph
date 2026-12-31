import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { UPDATE_CHANNELS, type UpdateChannel } from "./updateChannels";
import { isNewerVersion } from "./version";

export interface AvailableUpdate {
  latestVersion: string;
  currentVersion: string;
  channel: UpdateChannel;
}

// Discriminated result so callers can distinguish "newer release exists" from
// "already up to date" from "check failed": the banner only reacts to
// `available`, while the settings UI reports all three.
export type UpdateResult =
  | ({ status: "available" } & AvailableUpdate)
  | { status: "current"; channel: UpdateChannel }
  | { status: "error" };

interface ChannelRelease {
  channel: keyof typeof UPDATE_CHANNELS;
  version: string;
}

/**
 * Ask the channel Glyph was installed from for its newest version and compare
 * it to the running one. A failure is never answered from GitHub instead: that
 * would offer a version the channel may not have yet.
 *
 * Never throws: any failure (offline, rate limit, nothing published) resolves
 * to `{ status: "error" }`. A failed update check must stay silent, since it is
 * a convenience and not a critical path.
 */
export async function checkForUpdate(): Promise<UpdateResult> {
  try {
    const [currentVersion, release] = await Promise.all([
      getVersion(),
      invoke<ChannelRelease>("latest_release"),
    ]);
    const channel = UPDATE_CHANNELS[release.channel];
    if (!isNewerVersion(release.version, currentVersion)) {
      return { status: "current", channel };
    }
    return { status: "available", latestVersion: release.version, currentVersion, channel };
  } catch {
    return { status: "error" };
  }
}
