//! Hooks the media guard's requests up to `media_guard::open_media`, which
//! decides them. Tauri-runtime wiring, kept apart from it like
//! `navigation_runtime`: `with_webview` never reaches a real WebKit webview
//! under `MockRuntime`. The built-app smoke test plays a file through it.

use tauri::{Runtime, WebviewWindow};

/// Answers the guard's requests for a file, from every window: they share the
/// web context of the first one built, which lives as long as the app.
#[cfg(target_os = "linux")]
pub fn answer<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<()> {
    use crate::media_guard::{open_media, KEY};
    use gtk::{gio, glib};
    use tauri::Manager;
    use webkit2gtk::{UserMessage, UserMessageExt, WebContextExt, WebViewExt};

    let scope = window.asset_protocol_scope();
    window.with_webview(move |webview| {
        let Some(context) = webview.inner().context() else {
            return;
        };
        context.connect_user_message_received(move |_, message| {
            if message.name().as_deref() != Some("glyph-open-media") {
                return false;
            }
            let uri = message.parameters().and_then(|uri| uri.get::<String>());
            let (message, scope) = (message.clone(), scope.clone());
            // Off the main thread, which a slow disk or share would hold up.
            glib::spawn_future_local(async move {
                let file = gio::spawn_blocking(move || open_media(&scope, KEY.as_deref()?, &uri?))
                    .await
                    .ok()
                    .flatten();
                let file = file.map(|file| gio::UnixFDList::from_array([file]));
                let reply = UserMessage::with_fd_list("glyph-media", None, file.as_ref());
                message.send_reply(&reply);
            });
            true
        });
    })
}

#[cfg(not(target_os = "linux"))]
pub fn answer<R: Runtime>(_window: &WebviewWindow<R>) -> tauri::Result<()> {
    Ok(())
}
