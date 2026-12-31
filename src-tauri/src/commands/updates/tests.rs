use serde_json::{json, Value};
use tauri::test::{get_ipc_response, mock_builder, mock_context, noop_assets, INVOKE_KEY};
use tauri::webview::InvokeRequest;
use tauri::{Manager, WebviewWindowBuilder};

use super::super::plugins::test_support::{ok, LocalServer};
use super::channel::ALL;
use super::*;

// A test build is a direct download on every machine, so that is the channel
// the command detects and asks.
#[test]
fn the_command_answers_with_the_channel_and_its_newest_version() {
    let server = LocalServer::bind();
    let url = server.url().to_string();
    server.serve(vec![("/Direct", ok(br#"{"tag_name":"v0.29.0"}"#.to_vec()))]);

    let app = mock_builder()
        .invoke_handler(tauri::generate_handler![super::latest_release])
        .build(mock_context(noop_assets()))
        .expect("mock app builds");
    let webview = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .expect("webview builds");
    let call = || -> Result<Value, Value> {
        #[cfg(any(windows, target_os = "android"))]
        let page = "http://tauri.localhost";
        #[cfg(not(any(windows, target_os = "android")))]
        let page = "tauri://localhost";
        let request = InvokeRequest {
            cmd: "latest_release".into(),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            url: page.parse().unwrap(),
            body: tauri::ipc::InvokeBody::Json(json!({})),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        };
        get_ipc_response(&webview, request).map(|body| body.deserialize().unwrap())
    };

    // Codecov counts the attribute line by the macro's branch for state not yet managed.
    assert!(call().is_err());
    app.manage(ChannelAddresses(Box::new(move |channel| {
        Ok(format!("{url}/{channel:?}"))
    })));
    assert_eq!(
        call(),
        Ok(json!({ "channel": "direct", "version": "0.29.0" }))
    );
}

#[test]
fn the_app_asks_each_channels_own_service() {
    let addresses = ChannelAddresses::default();
    // On a machine that names no Ubuntu series, the PPA's is the same error.
    let os_release = std::fs::read_to_string("/etc/os-release").unwrap_or_default();
    for &channel in ALL {
        assert_eq!(
            (addresses.0)(channel),
            version::address(channel, &os_release)
        );
    }
}
