// Where each channel `latest_release` can name (commands/updates/channel.rs)
// takes its updates from. Package manager names are not translated.

export interface UpdateChannel {
  // The channel's own page for Glyph.
  url: string;
  // Absent for a copy downloaded by hand, whose page is the download.
  manager?: { name: string; command: string };
}

const HOMEBREW_TAP = "https://github.com/glyph-md/homebrew-tap";
const APT_COMMAND = "sudo apt update && sudo apt install --only-upgrade glyph";

export const UPDATE_CHANNELS = {
  // Fully qualified: homebrew-core ships an unrelated `glyph`. Homebrew and
  // Scoop refresh their copy of the tap or bucket only now and then.
  homebrewCask: {
    url: HOMEBREW_TAP,
    manager: { name: "Homebrew", command: "brew update && brew upgrade --cask glyph-md/tap/glyph" },
  },
  homebrewFormula: {
    url: HOMEBREW_TAP,
    manager: { name: "Homebrew", command: "brew update && brew upgrade glyph-md/tap/glyph" },
  },
  winget: {
    url: "https://github.com/microsoft/winget-pkgs/tree/master/manifests/h/hamidfzm/Glyph",
    manager: { name: "winget", command: "winget upgrade hamidfzm.Glyph" },
  },
  chocolatey: {
    url: "https://community.chocolatey.org/packages/glyph",
    manager: { name: "Chocolatey", command: "choco upgrade glyph" },
  },
  scoop: {
    url: "https://github.com/glyph-md/scoop-bucket",
    manager: { name: "Scoop", command: "scoop update; scoop update glyph" },
  },
  snap: {
    url: "https://snapcraft.io/glyph",
    manager: { name: "Snap Store", command: "sudo snap refresh glyph" },
  },
  aur: {
    url: "https://aur.archlinux.org/packages/glyph-md-bin",
    manager: { name: "AUR", command: "yay -S glyph-md-bin" },
  },
  ppa: {
    url: "https://launchpad.net/~hamidfzm/+archive/ubuntu/glyph",
    manager: { name: "PPA", command: APT_COMMAND },
  },
  apt: {
    url: "https://glyph-md.github.io/apt-repo/",
    manager: { name: "APT", command: APT_COMMAND },
  },
  dnf: {
    url: "https://glyph-md.github.io/rpm-repo/",
    manager: { name: "DNF", command: "sudo dnf upgrade --refresh glyph" },
  },
  direct: { url: "https://github.com/hamidfzm/glyph/releases/latest" },
} satisfies Record<string, UpdateChannel>;
