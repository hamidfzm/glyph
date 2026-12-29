//! The Linux media guard: `linux/media-guard.c`, a WebKit web extension that
//! leaves GStreamer in Glyph's web processes no source for a local file but its
//! own, for `asset://`. Without it a remote file a document embeds as media can
//! switch GStreamer to a local URI (a QuickTime reference movie's redirect, an
//! HLS segment), which it opens without WebKit or the CSP seeing it.
//!
//! WebKit hands `asset://` media to GStreamer as well, never to Tauri's asset
//! protocol handler, so the guard's source asks here for the file
//! ([`answer`]): the asset scope decides, as it does for an image, and the web
//! process gets the open file rather than a path. A remote redirect can name an
//! `asset://` URI too, so only one that carries this launch's key is answered,
//! which the page adds to the media URLs it writes (`mediaSrc` in
//! src/components/markdown/resolveAssetRef.ts).
//!
//! WebKit reads a context's web-extensions directory when it starts a web
//! process, so every webview Glyph builds names it, the main window included
//! (`setup_app` builds that one instead of Tauri).

#[cfg(target_os = "linux")]
use std::{
    fs::{self, File},
    io::Read,
    os::fd::AsRawFd,
    path::{Path, PathBuf},
    sync::LazyLock,
};

use tauri::{Manager, Runtime, WebviewWindow, WebviewWindowBuilder};

/// What a media URL has to carry for the app to open its file: 128 random
/// bits, new at each launch. Without a random source there is none, and local
/// media does not play.
#[cfg(target_os = "linux")]
static KEY: LazyLock<Option<String>> = LazyLock::new(|| {
    let mut bytes = [0; 16];
    File::open("/dev/urandom")
        .and_then(|mut random| random.read_exact(&mut bytes))
        .map_err(|e| eprintln!("No media key, so local media does not play: {e}"))
        .ok()?;
    Some(format!("{:032x}", u128::from_ne_bytes(bytes)))
});

/// Adds the guard's directory, and the key for the page, to a window about to
/// be built. The script runs in the page's own frame alone, not in a sandboxed
/// plugin's.
#[cfg(target_os = "linux")]
pub fn guard<'a, R: Runtime, M: Manager<R>>(
    app: &impl Manager<R>,
    mut builder: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    if let Some(dir) = extensions_dir(app.path().resource_dir().ok()) {
        builder = builder.extensions_path(dir);
    }
    if let Some(key) = KEY.as_deref() {
        builder = builder.initialization_script(format!("window.__GLYPH_MEDIA_KEY__={key:?};"));
    }
    builder
}

/// Answers the guard's requests for a file, from every window: they share the
/// web context of the first one built, which lives as long as the app.
#[cfg(target_os = "linux")]
pub fn answer<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<()> {
    use gtk::{gio, glib};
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

/// The file an `asset://` media URL names, open, when the URL carries `key` and
/// the asset scope allows the file.
#[cfg(target_os = "linux")]
fn open_media(scope: &tauri::scope::fs::Scope, key: &str, uri: &str) -> Option<File> {
    let path = uri
        .strip_prefix("asset://localhost/")?
        .strip_suffix(&format!("?key={key}"))?;
    let path = percent_encoding::percent_decode_str(path)
        .decode_utf8()
        .ok()?;
    // The file a link leads to is the one the scope has to allow.
    let path = fs::canonicalize(&*path).ok()?;
    // Asked before opening, since opening a device or a pipe is an effect.
    if !scope.is_allowed(&path) || !fs::metadata(&path).ok()?.is_file() {
        return None;
    }
    let file = File::open(&path).ok()?;
    allows_opened(scope, &file).then_some(file)
}

/// Asks the scope again of the file that opened, since a folder on the way to it
/// can have become a link meanwhile.
#[cfg(target_os = "linux")]
fn allows_opened(scope: &tauri::scope::fs::Scope, file: &File) -> bool {
    let opened = fs::read_link(format!("/proc/self/fd/{}", file.as_raw_fd()));
    file.metadata().is_ok_and(|info| info.is_file())
        && opened.is_ok_and(|path| scope.is_allowed(path))
}

/// The guard's directory under the resource directory, where
/// tauri.linux.conf.json bundles it (build.rs reads the path there). A missing
/// guard only warns, so remote media keeps playing.
#[cfg(target_os = "linux")]
fn extensions_dir(resources: Option<PathBuf>) -> Option<PathBuf> {
    let Some(resources) = resources else {
        eprintln!("No resource directory, so media runs without the media guard");
        return None;
    };
    let extension = resources.join(env!("GLYPH_MEDIA_GUARD"));
    if !extension.is_file() {
        eprintln!(
            "The media guard is missing from {}: remote media may open local files, and local media does not play",
            extension.display()
        );
    }
    extension.parent().map(Path::to_path_buf)
}

/// Only WebKitGTK follows such redirects.
#[cfg(not(target_os = "linux"))]
pub fn guard<'a, R: Runtime, M: Manager<R>>(
    _app: &impl Manager<R>,
    builder: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    builder
}

#[cfg(not(target_os = "linux"))]
pub fn answer<R: Runtime>(_window: &WebviewWindow<R>) -> tauri::Result<()> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::guard;
    use tauri::WebviewWindowBuilder;

    #[test]
    fn a_window_builds_with_the_guard() {
        let app = tauri::test::mock_app();
        let builder = WebviewWindowBuilder::new(&app, "main", Default::default());
        assert!(guard(&app, builder).build().is_ok());
    }
}

#[cfg(all(test, target_os = "linux"))]
mod linux_tests {
    use super::{allows_opened, extensions_dir, open_media, KEY};
    use crate::grants;
    use std::ffi::{c_char, c_int, c_void, CStr, CString};
    use std::fs::{self, File};
    use std::io::Read;
    use std::os::unix::fs::symlink;
    use std::path::Path;
    use std::ptr::{null, null_mut};
    use tauri::Manager;

    #[test]
    fn names_the_bundled_directory_with_or_without_the_guard() {
        let resources = tempfile::tempdir().unwrap();
        let bundled = resources.path().join(env!("GLYPH_MEDIA_GUARD"));
        let dir = bundled.parent().unwrap();
        assert_eq!(
            extensions_dir(Some(resources.path().into())).as_deref(),
            Some(dir)
        );
        fs::create_dir_all(dir).unwrap();
        fs::write(&bundled, b"").unwrap();
        assert_eq!(
            extensions_dir(Some(resources.path().into())).as_deref(),
            Some(dir)
        );
        assert_eq!(extensions_dir(None), None);
    }

    /// The URL the page writes for `path`: `convertFileSrc`, then the key.
    fn media_url(path: &Path, key: &str) -> String {
        let path = path.to_str().unwrap();
        let path = percent_encoding::utf8_percent_encode(path, percent_encoding::NON_ALPHANUMERIC);
        format!("asset://localhost/{path}?key={key}")
    }

    #[test]
    fn opens_a_granted_file_for_a_url_with_the_key() {
        let app = tauri::test::mock_app();
        let folder = tempfile::tempdir().unwrap();
        grants::allow_asset_dir(app.handle(), folder.path());
        let scope = app.asset_protocol_scope();
        for name in ["clip.webm", "50% of é?key=x.webm"] {
            let clip = folder.path().join(name);
            fs::write(&clip, name).unwrap();
            let mut read = String::new();
            open_media(&scope, "k", &media_url(&clip, "k"))
                .unwrap_or_else(|| panic!("{name} did not open"))
                .read_to_string(&mut read)
                .unwrap();
            assert_eq!(read, name);
        }

        // Through a link inside the folder too.
        fs::create_dir(folder.path().join("links")).unwrap();
        let link = folder.path().join("links/link.webm");
        symlink("../clip.webm", &link).unwrap();
        assert!(open_media(&scope, "k", &media_url(&link, "k")).is_some());
    }

    #[test]
    fn judges_the_file_that_opened() {
        let app = tauri::test::mock_app();
        let folder = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        grants::allow_asset_dir(app.handle(), folder.path());
        let scope = app.asset_protocol_scope();
        for (dir, allowed) in [(&folder, true), (&outside, false)] {
            let file = File::create(dir.path().join("clip.webm")).unwrap();
            assert_eq!(allows_opened(&scope, &file), allowed);
        }
        assert!(!allows_opened(&scope, &File::open(folder.path()).unwrap()));
    }

    #[test]
    fn opens_nothing_a_redirect_or_a_link_could_lead_to() {
        let app = tauri::test::mock_app();
        let folder = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let clip = folder.path().join("clip.webm");
        let secret = outside.path().join("secret.webm");
        fs::write(&clip, "").unwrap();
        fs::write(&secret, "").unwrap();
        symlink(&secret, folder.path().join("link.webm")).unwrap();
        let relative = Path::new("..")
            .join(outside.path().file_name().unwrap())
            .join("secret.webm");
        symlink(&relative, folder.path().join("relative.webm")).unwrap();
        let pipe = folder.path().join("pipe.webm");
        let made = std::process::Command::new("mkfifo").arg(&pipe).status();
        assert!(made.unwrap().success());
        grants::allow_asset_dir(app.handle(), folder.path());
        let scope = app.asset_protocol_scope();
        let opens = |uri: &str| open_media(&scope, "k", uri).is_some();

        let url = media_url(&clip, "k");
        assert!(opens(&url));
        // A granted file, by every URL that lacks the key.
        let bare = url.strip_suffix("?key=k").unwrap();
        for uri in [
            bare.to_string(),
            format!("{bare}?key="),
            format!("{bare}?key=other"),
            format!("{url}k"),
            format!("{url}#"),
            url.replacen("asset:", "file:", 1),
            url.replacen("localhost", "elsewhere", 1),
        ] {
            assert!(!opens(&uri), "{uri}");
        }
        // The key opens nothing but an existing regular file in the scope.
        for path in [
            secret.clone(),
            folder.path().join("link.webm"),
            // Both folders sit in the system's temp folder.
            folder.path().join("relative.webm"),
            folder.path().join(relative),
            folder.path().join("missing.webm"),
            folder.path().to_path_buf(),
            pipe,
        ] {
            assert!(!opens(&media_url(&path, "k")), "{}", path.display());
        }
        assert!(!opens("asset://localhost/%FF?key=k"));
    }

    #[test]
    fn the_key_is_128_random_bits() {
        let key = KEY.as_deref().unwrap();
        assert_eq!(key.len(), 32);
        assert!(key.bytes().all(|b| b.is_ascii_hexdigit()));
        assert_ne!(key.trim_matches('0'), "");
    }

    extern "C" {
        fn dlopen(file: *const c_char, mode: c_int) -> *mut c_void;
        fn dlsym(handle: *mut c_void, name: *const c_char) -> *mut c_void;
        fn dlerror() -> *const c_char;
    }

    const RTLD_NOW: c_int = 2;
    const RTLD_GLOBAL: c_int = 0x100;
    const GST_URI_SRC: c_int = 2;
    const GST_STATE_NULL: c_int = 1;
    const GST_STATE_PAUSED: c_int = 3;
    const GST_STATE_CHANGE_FAILURE: c_int = 0;
    const GST_PAD_MODE_PULL: c_int = 2;

    type Element = *mut c_void;

    /// The guard's entry point and the GStreamer calls the test makes, found
    /// through the guard, which links the libgstreamer the test binary does not.
    struct Guard {
        initialize: unsafe extern "C" fn(*mut c_void),
        gst_init: unsafe extern "C" fn(*mut c_int, *mut c_void),
        make_from_uri:
            unsafe extern "C" fn(c_int, *const c_char, *const c_char, *mut c_void) -> Element,
        get_factory: unsafe extern "C" fn(Element) -> *mut c_void,
        find_factory: unsafe extern "C" fn(*const c_char) -> *mut c_void,
        feature_rank: unsafe extern "C" fn(*mut c_void) -> c_int,
        object_get_name: unsafe extern "C" fn(*mut c_void) -> *mut c_char,
        set_state: unsafe extern "C" fn(Element, c_int) -> c_int,
        new_scheduling: unsafe extern "C" fn() -> *mut c_void,
        query: unsafe extern "C" fn(Element, *mut c_void) -> c_int,
        has_scheduling: unsafe extern "C" fn(*mut c_void, c_int) -> c_int,
        object_unref: unsafe extern "C" fn(*mut c_void),
        free: unsafe extern "C" fn(*mut c_void),
    }

    unsafe fn symbol<T: Copy>(handle: *mut c_void, name: &str) -> T {
        let name = CString::new(name).unwrap();
        let found = dlsym(handle, name.as_ptr());
        assert!(!found.is_null(), "{name:?} not found");
        std::mem::transmute_copy(&found)
    }

    /// Loads the guard the way WebKit does, without starting it.
    fn load() -> Guard {
        let path = CString::new(env!("GLYPH_MEDIA_GUARD_BUILT")).unwrap();
        unsafe {
            let handle = dlopen(path.as_ptr(), RTLD_NOW | RTLD_GLOBAL);
            assert!(!handle.is_null(), "{:?}", CStr::from_ptr(dlerror()));
            Guard {
                initialize: symbol(handle, "webkit_web_extension_initialize"),
                gst_init: symbol(handle, "gst_init"),
                make_from_uri: symbol(handle, "gst_element_make_from_uri"),
                get_factory: symbol(handle, "gst_element_get_factory"),
                find_factory: symbol(handle, "gst_element_factory_find"),
                feature_rank: symbol(handle, "gst_plugin_feature_get_rank"),
                object_get_name: symbol(handle, "gst_object_get_name"),
                set_state: symbol(handle, "gst_element_set_state"),
                new_scheduling: symbol(handle, "gst_query_new_scheduling"),
                query: symbol(handle, "gst_element_query"),
                has_scheduling: symbol(handle, "gst_query_has_scheduling_mode"),
                object_unref: symbol(handle, "gst_object_unref"),
                free: symbol(handle, "g_free"),
            }
        }
    }

    impl Guard {
        fn name(&self, object: *mut c_void) -> String {
            unsafe {
                let raw = (self.object_get_name)(object);
                let name = CStr::from_ptr(raw).to_string_lossy().into_owned();
                (self.free)(raw.cast());
                name
            }
        }

        /// Whether a demuxer can pull from the source GStreamer builds for
        /// `uri`. Pushed to instead, the Ogg one seeks seconds off.
        fn can_pull_from(&self, uri: &CStr) -> bool {
            unsafe {
                let source = (self.make_from_uri)(GST_URI_SRC, uri.as_ptr(), null(), null_mut());
                let query = (self.new_scheduling)();
                (self.query)(source, query) != 0
                    && (self.has_scheduling)(query, GST_PAD_MODE_PULL) != 0
            }
        }

        /// The source GStreamer builds for `uri`, by factory name, and what
        /// starting it returned; None when no source takes the URI.
        fn source_for(&self, uri: &str) -> Option<(String, c_int)> {
            let uri = CString::new(uri).unwrap();
            unsafe {
                let element = (self.make_from_uri)(GST_URI_SRC, uri.as_ptr(), null(), null_mut());
                if element.is_null() {
                    return None;
                }
                let name = self.name((self.get_factory)(element));
                let started = (self.set_state)(element, GST_STATE_PAUSED);
                (self.set_state)(element, GST_STATE_NULL);
                (self.object_unref)(element);
                Some((name, started))
            }
        }
    }

    /// Runs an ignored test in a process of its own: the guard changes the
    /// environment, which would race the other tests reading this one's, and
    /// stays registered with GStreamer.
    fn run_in_child(test: &str, plugins: Option<&Path>) {
        let mut child = std::process::Command::new(std::env::current_exe().unwrap());
        child
            .args([&format!("media_guard::linux_tests::{test}"), "--exact"])
            .arg("--ignored")
            .env("GLYPH_MEDIA_GUARD_CHILD", "1")
            .env_remove("WEBKIT_GST_ALLOWED_URI_PROTOCOLS");
        if let Some(dir) = plugins {
            child
                .env("GST_PLUGIN_SYSTEM_PATH", dir)
                .env("GST_REGISTRY", dir.join("registry.bin"));
        }
        let output = child.output().unwrap();
        let stdout = String::from_utf8_lossy(&output.stdout);
        assert!(output.status.success(), "{stdout}");
        assert!(stdout.contains("1 passed"), "{stdout}");
    }

    #[test]
    fn local_uris_reach_only_the_guards_sources_which_refuse_to_start() {
        run_in_child("guarded_sources", None);
    }

    #[test]
    fn a_player_without_gstreamer_plugins_has_a_sink_to_start_with() {
        let empty = tempfile::tempdir().unwrap();
        run_in_child("guarded_without_plugins", Some(empty.path()));
    }

    #[test]
    #[ignore = "a_player_without_gstreamer_plugins_has_a_sink_to_start_with runs it"]
    fn guarded_without_plugins() {
        if std::env::var_os("GLYPH_MEDIA_GUARD_CHILD").is_none() {
            return;
        }
        let guard = load();
        unsafe { (guard.gst_init)(null_mut(), null_mut()) };
        let sink = || unsafe { (guard.find_factory)(c"autoaudiosink".as_ptr()) };
        assert!(sink().is_null());
        unsafe { (guard.initialize)(null_mut()) };
        assert!(!sink().is_null());
    }

    #[test]
    #[ignore = "local_uris_reach_only_the_guards_sources_which_refuse_to_start runs it"]
    fn guarded_sources() {
        if std::env::var_os("GLYPH_MEDIA_GUARD_CHILD").is_none() {
            return;
        }
        let guard = load();
        unsafe { (guard.gst_init)(null_mut(), null_mut()) };
        let source = |uri| guard.source_for(uri).map(|(name, _)| name);
        // libgstreamer's own core plugin: what a file:// redirect opened.
        assert_eq!(source("file:///etc/hostname").as_deref(), Some("filesrc"));
        // WebKit hands GStreamer these itself, so they keep their sources.
        let webkit = [
            "http://127.0.0.1:1/x",
            "https://127.0.0.1:1/x",
            "blob:http://x/y",
            "data:,x",
            "appsrc://",
        ];
        let before = webkit.map(&source);

        unsafe { (guard.initialize)(null_mut()) };

        for uri in ["file:///etc/hostname", "FILE:///etc/hostname", "fd://0"] {
            let refused = Some(("glyphuriguard".to_string(), GST_STATE_CHANGE_FAILURE));
            assert_eq!(guard.source_for(uri), refused, "{uri}");
        }
        assert_eq!(webkit.map(&source), before);

        // Glyph's own source, which has no app to ask for the file here, and so
        // does not start. WebKit hands it `asset` because the guard says so.
        for uri in ["asset://localhost/x", "ASSET://localhost/x"] {
            let unanswered = Some(("glyphassetsrc".to_string(), GST_STATE_CHANGE_FAILURE));
            assert_eq!(guard.source_for(uri), unanswered, "{uri}");
        }
        assert!(guard.can_pull_from(c"asset://localhost/x"));
        // Above Tauri's own `asset` source, which opens any path it is given.
        let ours = unsafe { (guard.find_factory)(c"glyphassetsrc".as_ptr()) };
        assert_eq!(unsafe { (guard.feature_rank)(ours) }, c_int::MAX);
        let schemes = std::env::var("WEBKIT_GST_ALLOWED_URI_PROTOCOLS").unwrap();
        assert!(schemes.split(',').any(|s| s == "asset"), "{schemes}");
    }
}
