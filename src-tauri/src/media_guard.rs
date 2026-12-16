//! The Linux media guard: `linux/media-guard.c`, a WebKit web extension that
//! leaves GStreamer in Glyph's web processes a source only for the schemes
//! WebKit hands it itself, none for a local URI. Without it a remote file a
//! document embeds as media can switch GStreamer to a local URI (a QuickTime
//! reference movie's redirect, an HLS segment), which it opens without WebKit
//! or the CSP seeing it.
//!
//! WebKit reads a context's web-extensions directory when it starts the
//! context's first web process, so every webview Glyph builds names it, the
//! main window included (`setup_app` builds that one instead of Tauri).

use tauri::{Manager, Runtime, WebviewWindowBuilder};

/// Adds the guard's directory to a window about to be built.
#[cfg(target_os = "linux")]
pub fn guard<'a, R: Runtime, M: Manager<R>>(
    app: &impl Manager<R>,
    builder: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    // Where tauri.linux.conf.json bundles it (build.rs reads the path there).
    let Ok(resources) = app.path().resource_dir() else {
        eprintln!("No resource directory, so media runs without the media guard");
        return builder;
    };
    let extension = resources.join(env!("GLYPH_MEDIA_GUARD"));
    if !extension.is_file() {
        eprintln!(
            "The media guard is missing from {}: media may open local files",
            extension.display()
        );
    }
    match extension.parent() {
        Some(dir) => builder.extensions_path(dir),
        None => builder,
    }
}

/// Only WebKitGTK follows such redirects.
#[cfg(not(target_os = "linux"))]
pub fn guard<'a, R: Runtime, M: Manager<R>>(
    _app: &impl Manager<R>,
    builder: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    builder
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use std::ffi::{c_char, c_int, c_void, CStr, CString};
    use std::ptr::{null, null_mut};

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

    type Element = *mut c_void;

    /// The guard's entry point and the GStreamer calls the test makes, found
    /// through the guard, which links the libgstreamer the test binary does not.
    struct Guard {
        initialize: unsafe extern "C" fn(*mut c_void),
        gst_init: unsafe extern "C" fn(*mut c_int, *mut c_void),
        make_from_uri:
            unsafe extern "C" fn(c_int, *const c_char, *const c_char, *mut c_void) -> Element,
        get_factory: unsafe extern "C" fn(Element) -> *mut c_void,
        factory_find: unsafe extern "C" fn(*const c_char) -> *mut c_void,
        uri_protocols: unsafe extern "C" fn(*mut c_void) -> *const *const c_char,
        object_get_name: unsafe extern "C" fn(*mut c_void) -> *mut c_char,
        set_state: unsafe extern "C" fn(Element, c_int) -> c_int,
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
            assert!(
                !handle.is_null(),
                "{}",
                CStr::from_ptr(dlerror()).to_string_lossy()
            );
            Guard {
                initialize: symbol(handle, "webkit_web_extension_initialize"),
                gst_init: symbol(handle, "gst_init"),
                make_from_uri: symbol(handle, "gst_element_make_from_uri"),
                get_factory: symbol(handle, "gst_element_get_factory"),
                factory_find: symbol(handle, "gst_element_factory_find"),
                uri_protocols: symbol(handle, "gst_element_factory_get_uri_protocols"),
                object_get_name: symbol(handle, "gst_object_get_name"),
                set_state: symbol(handle, "gst_element_set_state"),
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

        fn claimed_schemes(&self, factory: &str) -> Vec<String> {
            let factory = CString::new(factory).unwrap();
            let mut schemes = Vec::new();
            unsafe {
                let factory = (self.factory_find)(factory.as_ptr());
                assert!(!factory.is_null());
                let mut scheme = (self.uri_protocols)(factory);
                while !(*scheme).is_null() {
                    schemes.push(CStr::from_ptr(*scheme).to_string_lossy().into_owned());
                    scheme = scheme.add(1);
                }
                (self.object_unref)(factory);
            }
            schemes
        }
    }

    /// GStreamer and the guard stay registered for the rest of the test
    /// process, which no other test uses.
    #[test]
    fn local_uris_reach_only_the_guard_which_refuses_to_start() {
        let guard = load();
        unsafe { (guard.gst_init)(null_mut(), null_mut()) };
        // libgstreamer's own core plugin: what a file:// redirect opened.
        let before = guard.source_for("file:///etc/hostname");
        assert_eq!(before.map(|(name, _)| name).as_deref(), Some("filesrc"));

        unsafe { (guard.initialize)(null_mut()) };

        for uri in ["file:///etc/hostname", "FILE:///etc/hostname", "fd://0"] {
            let refused = Some(("glyphuriguard".to_string(), GST_STATE_CHANGE_FAILURE));
            assert_eq!(guard.source_for(uri), refused, "{uri}");
        }
        let claimed = guard.claimed_schemes("glyphuriguard");
        for webkit in ["http", "https", "blob", "data", "appsrc"] {
            assert!(
                !claimed.iter().any(|s| s == webkit),
                "claims {webkit}: {claimed:?}"
            );
        }
    }
}
