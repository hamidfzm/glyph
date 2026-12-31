//! The update check. A package manager serves a release hours or days after it
//! is published, so the version offered is the one the installing channel has.

mod channel;
#[cfg(test)]
mod live;
#[cfg(test)]
mod tests;
mod version;

use channel::Channel;

type AddressOf = dyn Fn(Channel) -> Result<String, String> + Send + Sync;

/// Where each channel publishes its newest version. The app manages the
/// default; a test points it at a local server.
pub struct ChannelAddresses(Box<AddressOf>);

impl Default for ChannelAddresses {
    fn default() -> Self {
        Self(Box::new(version::address_here))
    }
}

#[derive(serde::Serialize)]
pub struct ChannelRelease {
    channel: Channel,
    version: String,
}

/// The channel this copy was installed from and the newest version it serves.
#[tauri::command]
pub async fn latest_release(
    addresses: tauri::State<'_, ChannelAddresses>,
) -> Result<ChannelRelease, String> {
    let channel = tauri::async_runtime::spawn_blocking(channel::detect)
        .await
        .map_err(|e| format!("cannot tell how Glyph was installed: {e}"))?;
    let version = version::newest_at(channel, &(addresses.0)(channel)?).await?;
    Ok(ChannelRelease { channel, version })
}
