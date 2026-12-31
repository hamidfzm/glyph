//! Asks every channel's live service for its newest version. Run by hand:
//! `cargo test --lib every_channel_answers -- --ignored --nocapture`

use super::channel::ALL;
use super::version::{address, newest_at};

#[tokio::test]
#[ignore = "needs the network"]
async fn every_channel_answers() {
    for &channel in ALL {
        let url = address(channel, "VERSION_CODENAME=noble\n").unwrap();
        let version = newest_at(channel, &url).await;
        println!("{channel:?}: {version:?}");
        assert!(version.is_ok(), "{channel:?}: {version:?}");
    }
}
