//! The newest version a channel can install, read from the channel itself.

use std::time::Duration;

use serde_json::Value;
use tauri_plugin_http::reqwest;

use super::channel::Channel;
use crate::http::fetch_capped;

/// The largest reply, winget's folder listing, is about a kilobyte a version.
const MAX_REPLY_BYTES: usize = 4 * 1024 * 1024;

pub(super) async fn newest_on(channel: Channel) -> Result<String, String> {
    let url = match channel {
        Channel::Ppa => ppa_url(&std::fs::read_to_string("/etc/os-release").unwrap_or_default())?,
        _ => source_url(channel),
    };
    newest_at(channel, &url).await
}

fn source_url(channel: Channel) -> String {
    let arch = debian_arch();
    match channel {
        Channel::HomebrewCask => {
            "https://raw.githubusercontent.com/glyph-md/homebrew-tap/main/Casks/glyph.rb".into()
        }
        Channel::HomebrewFormula => {
            "https://raw.githubusercontent.com/glyph-md/homebrew-tap/main/Formula/glyph.rb".into()
        }
        Channel::Scoop => {
            "https://raw.githubusercontent.com/glyph-md/scoop-bucket/main/bucket/glyph.json".into()
        }
        Channel::Winget => {
            "https://api.github.com/repos/microsoft/winget-pkgs/contents/manifests/h/hamidfzm/Glyph".into()
        }
        // The latest version that passed moderation.
        Channel::Chocolatey => {
            "https://community.chocolatey.org/api/v2/Packages()?$filter=Id%20eq%20'glyph'%20and%20IsLatestVersion".into()
        }
        Channel::Snap => "https://api.snapcraft.io/v2/snaps/info/glyph?fields=version".into(),
        Channel::Aur => "https://aur.archlinux.org/rpc/v5/info/glyph-md-bin".into(),
        Channel::Ppa => "https://api.launchpad.net/1.0/~hamidfzm/+archive/ubuntu/glyph?ws.op=getPublishedBinaries&binary_name=glyph&exact_match=true&status=Published".into(),
        Channel::Apt => format!(
            "https://glyph-md.github.io/apt-repo/dists/stable/main/binary-{arch}/Packages"
        ),
        Channel::Dnf => "https://glyph-md.github.io/rpm-repo/repodata/repomd.xml".into(),
        Channel::Direct => "https://api.github.com/repos/hamidfzm/glyph/releases/latest".into(),
    }
}

/// The PPA builds each Ubuntu series on its own, so ask about this one.
fn ppa_url(os_release: &str) -> Result<String, String> {
    let field = |name: &str| {
        os_release
            .lines()
            .find_map(|line| line.strip_prefix(name)?.strip_prefix('='))
            .map(|value| value.trim_matches('"'))
            .filter(|value| !value.is_empty() && value.bytes().all(|b| b.is_ascii_lowercase()))
    };
    // A derivative such as Linux Mint names its own release in the second.
    let series = field("UBUNTU_CODENAME")
        .or_else(|| field("VERSION_CODENAME"))
        .ok_or("cannot tell which Ubuntu series this is")?;
    Ok(format!(
        "{}&distro_arch_series=https://api.launchpad.net/1.0/ubuntu/{series}/{}",
        source_url(Channel::Ppa),
        debian_arch()
    ))
}

fn debian_arch() -> &'static str {
    match std::env::consts::ARCH {
        "x86_64" => "amd64",
        "aarch64" => "arm64",
        other => other,
    }
}

async fn newest_at(channel: Channel, url: &str) -> Result<String, String> {
    let client = reqwest::Client::builder()
        // GitHub refuses a request that names no agent.
        .user_agent("glyph")
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("cannot build the HTTP client: {e}"))?;
    let mut request = client.get(url);
    if channel == Channel::Snap {
        // The store refuses a request without it; 16 is the only series.
        request = request.header("Snap-Device-Series", "16");
    }
    let reply = fetch_capped(request, MAX_REPLY_BYTES).await?;
    newest_in(channel, &String::from_utf8_lossy(&reply))
        .ok_or_else(|| format!("no version of Glyph found at {url}"))
}

fn newest_in(channel: Channel, reply: &str) -> Option<String> {
    let newest = listed_versions(channel, reply)
        .iter()
        .filter_map(|version| upstream_version(version))
        .max()?;
    let parts: Vec<String> = newest.iter().map(u32::to_string).collect();
    Some(parts.join("."))
}

/// `0.29.0` from a tag (`v0.29.0`) or a package revision (`0.29.0-1~noble1`).
fn upstream_version(version: &str) -> Option<Vec<u32>> {
    version
        .trim()
        .trim_start_matches('v')
        .split(['-', '~', '+'])
        .next()?
        .split('.')
        .map(|part| part.parse().ok())
        .collect()
}

fn listed_versions(channel: Channel, reply: &str) -> Vec<String> {
    match channel {
        Channel::HomebrewCask | Channel::HomebrewFormula => between(reply, "version \"", "\""),
        Channel::Chocolatey => between(reply, "<d:Version>", "<"),
        // The release workflow publishes the version as the revision.
        Channel::Dnf => between(reply, "<revision>", "<"),
        Channel::Apt => between(reply, "\nVersion: ", "\n"),
        _ => {
            let json = serde_json::from_str(reply).unwrap_or_default();
            versions_in_json(channel, &json)
        }
    }
}

fn versions_in_json(channel: Channel, json: &Value) -> Vec<String> {
    let each = |list: &Value, field: &str| -> Vec<String> {
        let entries = list.as_array().into_iter().flatten();
        entries
            .filter_map(|entry| Some(entry[field].as_str()?.to_string()))
            .collect()
    };
    match channel {
        Channel::Winget => each(json, "name"),
        Channel::Aur => each(&json["results"], "Version"),
        Channel::Ppa => each(&json["entries"], "binary_package_version"),
        Channel::Snap => {
            let releases = json["channel-map"].as_array().into_iter().flatten();
            let installable = releases.filter(|release| {
                release["channel"]["name"] == "stable"
                    && release["channel"]["architecture"] == debian_arch()
            });
            each(&installable.cloned().collect(), "version")
        }
        Channel::Scoop => each(&Value::Array(vec![json.clone()]), "version"),
        _ => each(&Value::Array(vec![json.clone()]), "tag_name"),
    }
}

fn between(text: &str, start: &str, end: &str) -> Vec<String> {
    text.split(start)
        .skip(1)
        .filter_map(|rest| Some(rest.split_once(end)?.0.to_string()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::super::super::plugins::test_support::{ok, LocalServer};
    use super::*;

    /// Each channel's reply, cut down to the parts around the version.
    #[test]
    fn reads_the_newest_version_from_each_channels_reply() {
        let arch = debian_arch();
        let snap = format!(
            r#"{{"channel-map":[
                {{"channel":{{"architecture":"{arch}","name":"edge"}},"version":"0.31.0"}},
                {{"channel":{{"architecture":"riscv64","name":"stable"}},"version":"0.30.0"}},
                {{"channel":{{"architecture":"{arch}","name":"stable"}},"version":"0.29.0"}}]}}"#
        );
        for (channel, reply) in [
            (
                Channel::HomebrewCask,
                "cask \"glyph\" do\n  version \"0.29.0\"\n  sha256 \"770398\"\n",
            ),
            (
                Channel::HomebrewFormula,
                "  license \"MIT\"\n  version \"0.29.0\"\n",
            ),
            (Channel::Scoop, r#"{"version": "0.29.0", "license": "MIT"}"#),
            (
                Channel::Winget,
                r#"[{"name":"0.9.0"},{"name":"0.29.0"},{"name":"0.3.1"},{"name":".validation"}]"#,
            ),
            (
                Channel::Chocolatey,
                r#"<m:properties><d:Version>0.29.0</d:Version><d:VersionDownloadCount m:type="Edm.Int32">46</d:VersionDownloadCount>"#,
            ),
            (Channel::Snap, &snap),
            (
                Channel::Aur,
                r#"{"resultcount":1,"results":[{"Name":"glyph-md-bin","Version":"0.29.0-1"}],"version":5}"#,
            ),
            (
                Channel::Ppa,
                r#"{"total_size":1,"entries":[{"binary_package_version":"0.29.0-1~noble1"}]}"#,
            ),
            (
                Channel::Apt,
                "Package: glyph\nVersion: 0.9.0\nArchitecture: amd64\n\nPackage: glyph\nVersion: 0.29.0\nArchitecture: amd64\n",
            ),
            (
                Channel::Dnf,
                "<?xml version=\"1.0\"?>\n<repomd>\n  <revision>0.29.0</revision>\n",
            ),
            (Channel::Direct, r#"{"tag_name":"v0.29.0","name":"v0.29.0"}"#),
        ] {
            assert_eq!(
                newest_in(channel, reply).as_deref(),
                Some("0.29.0"),
                "{channel:?}"
            );
        }
    }

    #[test]
    fn finds_no_version_where_none_is_published() {
        for (channel, reply) in [
            (Channel::Ppa, r#"{"total_size":0,"entries":[]}"#),
            (Channel::Aur, r#"{"resultcount":0,"results":[]}"#),
            (Channel::Direct, r#"{"message":"rate limited"}"#),
            (Channel::Direct, r#"{"tag_name":"nightly"}"#),
            (Channel::Scoop, "not json"),
            (Channel::Chocolatey, "<feed></feed>"),
        ] {
            assert_eq!(newest_in(channel, reply), None, "{channel:?} {reply}");
        }
    }

    #[test]
    fn the_ppa_is_asked_about_the_running_ubuntu_series() {
        let series = |os_release: &str| {
            let url = ppa_url(os_release).ok()?;
            let (_, series) = url.split_once("/1.0/ubuntu/")?;
            Some(series.split_once('/')?.0.to_string())
        };
        let noble = Some("noble".to_string());
        assert_eq!(series("ID=ubuntu\nVERSION_CODENAME=noble\n"), noble);
        assert_eq!(
            series("ID=linuxmint\nVERSION_CODENAME=wilma\nUBUNTU_CODENAME=\"noble\"\n"),
            noble
        );
        for unusable in ["", "VERSION_CODENAME=\n", "VERSION_CODENAME=a/../b\n"] {
            assert_eq!(series(unusable), None, "{unusable:?}");
        }
    }

    #[test]
    fn every_channel_is_read_over_https_from_its_own_service() {
        for channel in super::super::channel::ALL {
            let url = source_url(channel);
            let host = url
                .strip_prefix("https://")
                .and_then(|rest| rest.split('/').next());
            assert!(
                host.is_some_and(|host| !host.is_empty()),
                "{channel:?}: {url}"
            );
        }
        let url = |channel| source_url(channel);
        assert!(url(Channel::Chocolatey).starts_with("https://community.chocolatey.org/"));
        assert!(url(Channel::Snap).starts_with("https://api.snapcraft.io/"));
        assert!(url(Channel::Direct).ends_with("/hamidfzm/glyph/releases/latest"));
    }

    #[tokio::test]
    async fn asks_the_channel_and_reports_a_reply_it_cannot_use() {
        let server = LocalServer::bind();
        let at = |path: &str| format!("{}{path}", server.url());
        let (found, empty, missing) = (at("/found"), at("/empty"), at("/missing"));
        server.serve(vec![
            ("/found", ok(br#"{"version":"0.29.0"}"#.to_vec())),
            ("/empty", ok(b"{}".to_vec())),
        ]);

        assert_eq!(
            newest_at(Channel::Scoop, &found).await,
            Ok("0.29.0".to_string())
        );
        let unpublished = newest_at(Channel::Scoop, &empty).await.unwrap_err();
        assert!(unpublished.contains("no version"), "{unpublished}");
        let failed = newest_at(Channel::Scoop, &missing).await.unwrap_err();
        assert!(failed.contains("404"), "{failed}");
    }

    /// Run by hand against the live services:
    /// `cargo test --lib every_channel_answers -- --ignored --nocapture`
    #[tokio::test]
    #[ignore = "needs the network"]
    async fn every_channel_answers() {
        for channel in super::super::channel::ALL {
            if channel == Channel::Ppa {
                continue;
            }
            let version = newest_at(channel, &source_url(channel)).await;
            println!("{channel:?}: {version:?}");
            assert!(version.is_ok(), "{channel:?}: {version:?}");
        }
        let ppa = ppa_url("VERSION_CODENAME=noble\n").unwrap();
        println!("Ppa: {:?}", newest_at(Channel::Ppa, &ppa).await);
    }
}
