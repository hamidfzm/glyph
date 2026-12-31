//! The update check. A package manager serves a release hours or days after it
//! is published, so the version offered is the one the installing channel has.

mod channel;
mod version;

use channel::Channel;

#[derive(serde::Serialize)]
pub struct ChannelRelease {
    channel: Channel,
    version: String,
}

/// The channel this copy was installed from and the newest version it serves.
#[tauri::command]
pub async fn latest_release() -> Result<ChannelRelease, String> {
    let channel = tauri::async_runtime::spawn_blocking(channel::detect)
        .await
        .map_err(|e| format!("cannot tell how Glyph was installed: {e}"))?;
    let version = version::newest_on(channel).await?;
    Ok(ChannelRelease { channel, version })
}
