// Runtime half of multi-window routing: focusing, spawning, and messaging real
// Tauri windows. Focusing and spawning drive the live window manager, so their
// effects can't be observed from `MockRuntime`; the testable decision logic
// lives in [`crate::windows`] and this file is excluded from codecov (see
// codecov.yml), mirroring `menu_runtime`. The command wrappers are still
// exercised below for the parts a mock app can see: the grant checks that gate
// `request_open` and `open_in_new_window`, and the registry writes.

use tauri::{AppHandle, Emitter, Manager, Runtime, State, WebviewUrl, WebviewWindowBuilder};

use crate::grants::{self, GrantRegistry};
use crate::windows::{
    route_open, route_opens, OpenKind, OpenRoute, OpenTarget, PendingOpen, WindowRegistry,
};

/// Mint the grant for a backend-observed open and mirror it into the
/// asset-protocol scope; grant failures are ignored (the open surfaces the
/// error and the path stays denied).
fn grant_open<R: Runtime>(app: &AppHandle<R>, kind: OpenKind, path: &str) {
    let Some(registry) = app.try_state::<GrantRegistry>() else {
        return;
    };
    match kind {
        OpenKind::Folder => {
            if let Ok(canonical) = registry.grant_workspace(std::path::Path::new(path)) {
                grants::allow_asset_dir(app, &canonical);
            }
        }
        OpenKind::File => {
            if let Ok(canonical) = registry.grant_file(std::path::Path::new(path)) {
                grants::allow_asset_file(app, &canonical);
            }
        }
    }
}

/// Have GTK tell [`DragSources`] whether each drag over `window` began in
/// this process, so the drop handler can refuse the page's own drags (see
/// `windows/drag_source.rs`). `drag-motion` fires on the drop target before
/// wry queues the drop, so the record is written before it is read.
#[cfg(target_os = "linux")]
pub fn watch_drag_source<R: Runtime>(window: &tauri::WebviewWindow<R>) {
    use crate::windows::DragSources;
    use gtk::prelude::*;

    let app = window.app_handle().clone();
    let label = window.label().to_string();
    let _ = window.with_webview(move |webview| {
        webview
            .inner()
            .connect_drag_motion(move |_, context, _, _, _| {
                if let Some(sources) = app.try_state::<DragSources>() {
                    sources.record(&label, context.drag_get_source_widget().is_some());
                }
                // Not handled here: the webview still decides what the drag
                // may do.
                false
            });
    });
}

/// Windows and macOS read only the OS file list from a drop, which a page
/// cannot write, so there is nothing to record.
#[cfg(not(target_os = "linux"))]
pub fn watch_drag_source<R: Runtime>(_window: &tauri::WebviewWindow<R>) {}

/// Tells a window that opens are waiting in its queue. It carries no path:
/// the frontend answers with `take_pending_opens` (see `windows/pending.rs`).
const OPENS_PENDING_EVENT: &str = "opens-pending";

/// Bring a window to the front (un-minimizing and showing it first).
pub fn focus_window<R: Runtime>(app: &AppHandle<R>, label: &str) {
    if let Some(window) = app.get_webview_window(label) {
        // Mobile windows can't be minimized, and the method doesn't exist there.
        #[cfg(desktop)]
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// The window holding focus, if any of this app's windows does.
pub fn focused_window_label<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    app.webview_windows()
        .into_iter()
        .find(|(_, w)| w.is_focused().unwrap_or(false))
        .map(|(label, _)| label)
}

/// The window an OS-level open (or menu action) should treat as "current":
/// the focused one, else `main`, else any window. Preferring `main` keeps the
/// no-focus fallback deterministic instead of HashMap iteration order.
pub fn current_window_label<R: Runtime>(app: &AppHandle<R>) -> String {
    if let Some(label) = focused_window_label(app) {
        return label;
    }
    let windows = app.webview_windows();
    if windows.contains_key("main") {
        return "main".to_string();
    }
    windows
        .into_keys()
        .next()
        .unwrap_or_else(|| "main".to_string())
}

/// Route and apply an open request against the live window set, letting it
/// adopt into the current window where that makes sense.
pub fn open_in_app<R: Runtime>(
    app: &AppHandle<R>,
    registry: &WindowRegistry,
    kind: OpenKind,
    path: String,
    current_label: &str,
) {
    open_with_target(
        app,
        registry,
        kind,
        path,
        current_label,
        OpenTarget::Current,
    );
}

/// Route and apply every open of one launch, in order (see [`route_opens`]).
pub fn open_all_in_app<R: Runtime>(
    app: &AppHandle<R>,
    registry: &WindowRegistry,
    opens: Vec<PendingOpen>,
    current_label: &str,
) {
    for open in &opens {
        grant_open(app, open.kind, &open.path);
    }
    for route in route_opens(&opens, &registry.snapshot(), current_label) {
        apply_route(app, registry, route);
    }
}

/// Route and apply an open request against the live window set.
fn open_with_target<R: Runtime>(
    app: &AppHandle<R>,
    registry: &WindowRegistry,
    kind: OpenKind,
    path: String,
    current_label: &str,
    target: OpenTarget,
) {
    grant_open(app, kind, &path);
    let route = route_open(kind, &path, &registry.snapshot(), current_label, target);
    apply_route(app, registry, route);
}

fn apply_route<R: Runtime>(app: &AppHandle<R>, registry: &WindowRegistry, route: OpenRoute) {
    match route {
        OpenRoute::Focus(label) => focus_window(app, &label),
        OpenRoute::Adopt(label, pending) => {
            // A window that has not mounted is still hidden and reveals itself
            // after its first paint, so it is not shown from here.
            if registry.queue_open(&label, pending) {
                focus_window(app, &label);
            }
            // emit_to targets just this window; a window's `.emit` would
            // broadcast to every window in Tauri v2.
            let _ = app.emit_to(&label, OPENS_PENDING_EVENT, ());
        }
        OpenRoute::NewWindow(pending) => spawn_window(app, registry, pending),
    }
}

/// Spawn a new window pre-loaded with `pending`. The path is registered
/// immediately so a second request for it focuses this window instead of
/// spawning a duplicate, and injected as `window.__GLYPH_OPEN__` so the
/// frontend adopts it on mount. `__GLYPH_PRIMARY__ = false` marks the window as
/// secondary (it neither persists nor restores the session).
///
/// The build runs off-thread: every caller sits on the main thread (sync
/// command, drag-drop, single-instance callback), and building a webview there
/// deadlocks Windows (wry#583). WebView2 init completes via the message pump
/// the caller is blocking, freezing every window and leaving the new one white.
fn spawn_window<R: Runtime>(app: &AppHandle<R>, registry: &WindowRegistry, pending: PendingOpen) {
    let label = registry.next_label();
    match pending.kind {
        OpenKind::Folder => registry.set_workspace(&label, Some(pending.path.clone())),
        OpenKind::File => registry.add_file(&label, pending.path.clone()),
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let payload = serde_json::to_string(&pending).unwrap_or_else(|_| "null".to_string());
        let script = format!("window.__GLYPH_OPEN__={payload};window.__GLYPH_PRIMARY__=false;");
        // Hidden like the main window (tauri.conf.json visible: false): the
        // frontend's useWindowReveal shows it after the first themed paint,
        // instead of flashing a white native window while the webview loads.
        let builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
            .title("Glyph")
            .inner_size(960.0, 720.0)
            .visible(false)
            .initialization_script(&script);
        #[allow(unused_mut)]
        let mut builder = crate::media_guard::guard(&app, builder);
        // Windows cannot share one native menu across windows (a Win32 HMENU
        // attaches to a single window), so each spawned window gets its own
        // menu instance instead of inheriting the app-wide one. Its state and
        // labels are pushed by the window's own frontend on mount.
        #[cfg(windows)]
        if let Ok((menu, refs)) = crate::menu::build_menu(&app, Some(&label)) {
            let _ = crate::menu::apply_menu_state(&refs, &crate::menu::MenuStateFlags::default());
            if let Some(menus) = app.try_state::<crate::menu::MenuRegistry<R>>() {
                menus.insert(&label, refs);
            }
            builder = builder.menu(menu);
        }
        let built = builder.build();
        if let Ok(window) = &built {
            watch_drag_source(window);
        }
        if built.is_err() {
            // The window will never report back, so drop the phantom registry
            // entry that would swallow future open requests.
            if let Some(registry) = app.try_state::<WindowRegistry>() {
                registry.remove(&label);
            }
            // No Destroyed event fires for a window that was never built.
            #[cfg(windows)]
            if let Some(menus) = app.try_state::<crate::menu::MenuRegistry<R>>() {
                menus.remove(&label);
            }
        }
    });
}

/// Hand the calling window the opens queued for it. The frontend calls this
/// when nudged, and once on mount after attaching its listener. Every path in
/// the queue was granted when it was routed, and a window can only ever take
/// its own queue.
#[tauri::command]
pub fn take_pending_opens<R: Runtime>(
    window: tauri::WebviewWindow<R>,
    registry: State<'_, WindowRegistry>,
) -> Vec<PendingOpen> {
    registry.take_pending(window.label())
}

/// Frontend reports the workspace its window now shows (or `None` when cleared),
/// keeping the routing registry current. It is also the one root the window's
/// assistant reads (`mcp::assistant`). A report only: the root is a
/// renderer-supplied path, so no grant is minted here. Every way a window
/// comes to show a workspace (pickers, CLI, drag-and-drop, second instance,
/// session restore seeded in setup) already granted it.
#[tauri::command]
pub fn set_window_workspace<R: Runtime>(
    window: tauri::WebviewWindow<R>,
    registry: State<'_, WindowRegistry>,
    root: Option<String>,
) {
    registry.set_workspace(window.label(), root);
}

/// Frontend reports the file tabs its window has open, keeping the routing
/// registry current so a request for an open file focuses the window showing it
/// and a Save As onto it is refused. The window's assistant takes its active note
/// only from among these.
#[tauri::command]
pub fn set_window_files<R: Runtime>(
    window: tauri::WebviewWindow<R>,
    registry: State<'_, WindowRegistry>,
    paths: Vec<String>,
) {
    registry.set_files(window.label(), paths);
    publish_documents(window.app_handle(), &registry);
}

/// Frontend reports which of its file tabs hold edits not yet saved, so
/// `glyph mcp` can refuse to write over one. A report, not a grant: nothing
/// here widens what the renderer or an agent may touch.
#[tauri::command]
pub fn set_window_unsaved<R: Runtime>(
    window: tauri::WebviewWindow<R>,
    registry: State<'_, WindowRegistry>,
    paths: Vec<String>,
) {
    registry.set_unsaved(window.label(), paths);
    publish_documents(window.app_handle(), &registry);
}

/// Forget a window that has closed. What it had open and unsaved leaves the
/// published list with it, or `glyph mcp` would keep off those notes until
/// another window reported.
pub fn forget_window<R: Runtime>(app: &AppHandle<R>, registry: &WindowRegistry, label: &str) {
    registry.remove(label);
    publish_documents(app, registry);
}

/// Tell `glyph mcp` what every window has open and unsaved. Only the process
/// holding the instance lock has one to tell it through: an export's
/// throwaway window is not one anyone edits in.
#[cfg(desktop)]
pub fn publish_documents<R: Runtime>(app: &AppHandle<R>, registry: &WindowRegistry) {
    if let Some(lock) = app.try_state::<crate::data_dir::InstanceLock>() {
        let (open, unsaved) = registry.documents();
        lock.publish(&crate::data_dir::OpenDocuments { open, unsaved });
    }
}

#[cfg(not(desktop))]
pub fn publish_documents<R: Runtime>(_: &AppHandle<R>, _: &WindowRegistry) {}

/// In-app Open Folder request (the Rust folder picker's result), routed the
/// same way as OS-level launches with the calling window as current.
///
/// The path arrives from the renderer, so it is checked before anything is
/// routed: it must already be a granted workspace root, which a picker result
/// is. Routing re-grants the path recursively via `grant_open`, so a subfolder
/// of a granted root, or an exact-file grant, is refused too (INV-5, INV-6).
#[tauri::command]
pub fn request_open<R: Runtime>(
    window: tauri::WebviewWindow<R>,
    app: AppHandle<R>,
    registry: State<'_, WindowRegistry>,
    grants: State<'_, GrantRegistry>,
    path: String,
) -> Result<(), String> {
    grants.ensure_workspace(&path)?;
    let label = window.label().to_string();
    open_in_app(&app, &registry, OpenKind::Folder, path, &label);
    Ok(())
}

/// Explicit "Open in new window" for a note the renderer names.
///
/// Reachable from ordinary UI (the file tree, the tab strip), so like
/// `request_open` the path is checked against the existing grants *before*
/// anything is routed. A new window can therefore only ever show what this
/// process is already allowed to read: the action cannot widen the session's
/// filesystem scope (INV-5, INV-6).
///
/// Files only, deliberately. A renderer-chosen `kind` would let a caller name a
/// path granted as an exact file and have the folder branch re-grant it as a
/// recursive workspace root. Folders already reach a new window through
/// `request_open`, which routes a dialog-chosen root.
#[tauri::command]
pub fn open_in_new_window<R: Runtime>(
    window: tauri::WebviewWindow<R>,
    app: AppHandle<R>,
    registry: State<'_, WindowRegistry>,
    grants: State<'_, GrantRegistry>,
    path: String,
) -> Result<(), String> {
    grants.ensure_readable(&path)?;
    let label = window.label().to_string();
    // The caller closed the source tab before invoking, so drop the path from
    // its entry now instead of waiting for that window's next report. The
    // spawned window checks "is this open elsewhere" as it mounts and would
    // otherwise race a stale entry and bounce straight back to the caller.
    registry.remove_file(&label, &path);
    open_with_target(
        &app,
        &registry,
        OpenKind::File,
        path,
        &label,
        OpenTarget::NewWindow,
    );
    Ok(())
}

/// Whether another window already shows `path`, raising it when `focus` is set.
///
/// A note lives in one window: two windows over one file would each hold their
/// own edit buffer and autosave chain, and the later write would silently
/// discard the other's edits. Every in-window open consults this before loading
/// a second copy, and a Save As before it takes a path. An implicit open and a
/// Save As pass `focus: false`: a workspace auto-loading its remembered file
/// cannot yank the user to another window, and a refused Save As keeps its
/// notice in view.
#[tauri::command]
pub fn window_showing_file<R: Runtime>(
    window: tauri::WebviewWindow<R>,
    app: AppHandle<R>,
    registry: State<'_, WindowRegistry>,
    path: String,
    focus: bool,
) -> bool {
    let label = window.label().to_string();
    match registry.snapshot().window_with_file(&path, &label) {
        Some(other) => {
            if focus {
                focus_window(&app, other);
            }
            true
        }
        None => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::test::{mock_app, MockRuntime};
    use tauri::WebviewWindowBuilder;

    /// A mock app with a "main" window plus the registries the commands read.
    /// Routing decisions themselves are covered in `crate::windows`; these
    /// tests pin the command-surface behavior a mock runtime can observe.
    fn app_with_registries() -> (tauri::App<MockRuntime>, tauri::WebviewWindow<MockRuntime>) {
        let app = mock_app();
        let window = WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .expect("mock main window should build");
        app.manage(WindowRegistry::new());
        app.manage(GrantRegistry::default());
        (app, window)
    }

    fn unique_tmp(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "glyph_windows_runtime_{}_{}",
            name,
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn open_in_new_window_denies_a_path_outside_every_grant() {
        // The renderer names this path, so an ungranted one must be refused
        // before anything is routed: a new window cannot widen session scope.
        let (app, window) = app_with_registries();
        let result = open_in_new_window(
            window,
            app.handle().clone(),
            app.state::<WindowRegistry>(),
            app.state::<GrantRegistry>(),
            "/nowhere/secret.md".to_string(),
        );

        assert!(result.is_err());
        assert!(result.unwrap_err().contains("outside the allowed"));
        // Nothing was routed, so no window was registered for the path.
        assert!(app.state::<WindowRegistry>().snapshot().files.is_empty());
    }

    /// A workspace grant reads its `.git` directory but never writes it. The
    /// new window holds the file as an exact grant, which is held to the same
    /// rule, so the open widens nothing.
    #[test]
    fn open_in_new_window_leaves_a_git_directory_unwritable() {
        let dir = unique_tmp("git_dir");
        let git = dir.join(".git");
        std::fs::create_dir_all(&git).unwrap();
        let config = git.join("config");
        std::fs::write(&config, "[core]\n").unwrap();
        let path = config.to_string_lossy().to_string();

        let (app, window) = app_with_registries();
        let grants = app.state::<GrantRegistry>();
        grants.grant_workspace(&dir).unwrap();
        // Another window already holds it, so routing takes the Focus branch
        // rather than starting a real window build this test never joins.
        app.state::<WindowRegistry>()
            .set_files("w1", vec![path.clone()]);

        open_in_new_window(
            window,
            app.handle().clone(),
            app.state::<WindowRegistry>(),
            app.state::<GrantRegistry>(),
            path.clone(),
        )
        .unwrap();
        let err = grants.ensure_writable(&path).unwrap_err();
        assert!(err.starts_with("path is inside a .git directory"), "{err}");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn open_in_new_window_accepts_a_granted_path() {
        let dir = unique_tmp("granted");
        let file = dir.join("note.md");
        std::fs::write(&file, "hello").unwrap();
        let path = file.to_string_lossy().to_string();

        let (app, window) = app_with_registries();
        app.state::<GrantRegistry>().grant_workspace(&dir).unwrap();
        // Another window already holds it, so routing takes the Focus branch
        // rather than starting a real window build this test never joins.
        app.state::<WindowRegistry>()
            .set_files("w1", vec![path.clone()]);

        let result = open_in_new_window(
            window,
            app.handle().clone(),
            app.state::<WindowRegistry>(),
            app.state::<GrantRegistry>(),
            path,
        );
        assert!(result.is_ok());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn set_window_files_records_the_calling_window_only() {
        let (app, window) = app_with_registries();
        set_window_files(
            window,
            app.state::<WindowRegistry>(),
            vec!["/a/note.md".to_string()],
        );

        assert_eq!(
            app.state::<WindowRegistry>().snapshot().files,
            vec![("main".to_string(), vec!["/a/note.md".to_string()])]
        );
    }

    #[cfg(desktop)]
    #[test]
    fn open_and_unsaved_reports_are_published_while_the_lock_is_held() {
        use crate::data_dir::{hold_instance_lock, read_store_in, OpenDocuments, OPEN_DOCUMENTS};

        let dir = tempfile::TempDir::new().unwrap();
        let published = || -> OpenDocuments {
            serde_json::from_str(&read_store_in(dir.path(), OPEN_DOCUMENTS).unwrap()).unwrap()
        };
        let note = "/a/note.md".to_string();

        let (app, window) = app_with_registries();
        app.manage(hold_instance_lock(dir.path()).unwrap());
        set_window_files(
            window.clone(),
            app.state::<WindowRegistry>(),
            vec![note.clone()],
        );
        assert_eq!(
            published(),
            OpenDocuments {
                open: vec![note.clone()],
                unsaved: Vec::new()
            }
        );

        set_window_unsaved(window, app.state::<WindowRegistry>(), vec![note.clone()]);
        assert_eq!(published().unsaved, std::slice::from_ref(&note));
        // The report is a renderer-supplied path: it must not become readable.
        assert!(app
            .state::<GrantRegistry>()
            .ensure_readable("/a/note.md")
            .is_err());

        // Closed with the note still unsaved, the window takes it off the list.
        forget_window(app.handle(), &app.state::<WindowRegistry>(), "main");
        assert_eq!(published(), OpenDocuments::default());
    }

    #[test]
    fn set_window_workspace_records_routing_state_without_minting_a_grant() {
        let dir = unique_tmp("report_workspace");
        let root = dir.to_string_lossy().to_string();
        let (app, window) = app_with_registries();

        set_window_workspace(window, app.state::<WindowRegistry>(), Some(root.clone()));

        assert!(app
            .state::<WindowRegistry>()
            .snapshot()
            .workspaces
            .contains(&("main".to_string(), Some(root.clone()))));
        // The report is a renderer-supplied path: it must not become readable.
        assert!(app
            .state::<GrantRegistry>()
            .ensure_workspace(&root)
            .is_err());
        assert!(app.state::<GrantRegistry>().ensure_readable(&root).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn request_open_denies_an_ungranted_folder_and_mints_nothing() {
        let dir = unique_tmp("request_ungranted");
        let root = dir.to_string_lossy().to_string();
        let (app, window) = app_with_registries();

        let result = request_open(
            window,
            app.handle().clone(),
            app.state::<WindowRegistry>(),
            app.state::<GrantRegistry>(),
            root.clone(),
        );

        assert!(result.unwrap_err().contains("outside the allowed"));
        assert!(app.state::<GrantRegistry>().ensure_readable(&root).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn request_open_denies_a_subfolder_of_a_granted_workspace() {
        // A folder open re-grants recursively, so only an exact workspace root
        // may pass; a subfolder (or an exact-file grant) must not widen.
        let dir = unique_tmp("request_subfolder");
        let sub = dir.join("sub");
        std::fs::create_dir_all(&sub).unwrap();
        let (app, window) = app_with_registries();
        app.state::<GrantRegistry>().grant_workspace(&dir).unwrap();

        let result = request_open(
            window,
            app.handle().clone(),
            app.state::<WindowRegistry>(),
            app.state::<GrantRegistry>(),
            sub.to_string_lossy().to_string(),
        );

        assert!(result.is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn request_open_accepts_a_granted_workspace_root() {
        let dir = unique_tmp("request_granted");
        let root = dir.to_string_lossy().to_string();
        let (app, window) = app_with_registries();
        app.state::<GrantRegistry>().grant_workspace(&dir).unwrap();
        // Another window already shows it, so routing takes the Focus branch
        // rather than starting a real window build this test never joins.
        app.state::<WindowRegistry>()
            .set_workspace("w1", Some(root.clone()));

        let result = request_open(
            window,
            app.handle().clone(),
            app.state::<WindowRegistry>(),
            app.state::<GrantRegistry>(),
            root,
        );

        assert!(result.is_ok());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn window_showing_file_reports_a_note_held_by_another_window() {
        let (app, window) = app_with_registries();
        app.state::<WindowRegistry>()
            .set_files("w1", vec!["/a/note.md".to_string()]);

        assert!(window_showing_file(
            window,
            app.handle().clone(),
            app.state::<WindowRegistry>(),
            "/a/note.md".to_string(),
            true,
        ));
    }

    #[test]
    fn window_showing_file_ignores_the_calling_window_s_own_tabs() {
        // Re-opening a note you already have is a tab activation, not a bounce.
        let (app, window) = app_with_registries();
        app.state::<WindowRegistry>()
            .set_files("main", vec!["/a/note.md".to_string()]);

        assert!(!window_showing_file(
            window,
            app.handle().clone(),
            app.state::<WindowRegistry>(),
            "/a/note.md".to_string(),
            true,
        ));
    }

    #[test]
    fn window_showing_file_is_false_for_a_note_open_nowhere() {
        let (app, window) = app_with_registries();
        assert!(!window_showing_file(
            window,
            app.handle().clone(),
            app.state::<WindowRegistry>(),
            "/a/note.md".to_string(),
            true,
        ));
    }

    #[test]
    fn open_in_new_window_releases_the_note_from_the_calling_window() {
        let dir = unique_tmp("release");
        let file = dir.join("note.md");
        std::fs::write(&file, "hello").unwrap();
        let path = file.to_string_lossy().to_string();

        let (app, window) = app_with_registries();
        app.state::<GrantRegistry>().grant_workspace(&dir).unwrap();
        let registry = app.state::<WindowRegistry>();
        registry.set_files("main", vec![path.clone()]);
        // Held elsewhere too, so this routes to Focus; the release under test
        // happens before routing either way.
        registry.set_files("w1", vec![path.clone()]);

        open_in_new_window(
            window,
            app.handle().clone(),
            app.state::<WindowRegistry>(),
            app.state::<GrantRegistry>(),
            path.clone(),
        )
        .unwrap();

        // "main" no longer claims it, so the spawned window is not bounced back.
        let files = registry.snapshot().files;
        let main_files = files
            .iter()
            .find(|(label, _)| label == "main")
            .map(|(_, paths)| paths.clone())
            .unwrap_or_default();
        assert!(!main_files.contains(&path));

        let _ = std::fs::remove_dir_all(&dir);
    }

    fn file_open(path: &str) -> PendingOpen {
        PendingOpen {
            kind: OpenKind::File,
            path: path.to_string(),
        }
    }

    #[test]
    fn take_pending_opens_hands_a_window_its_own_queue_only() {
        let (app, window) = app_with_registries();
        let registry = app.state::<WindowRegistry>();
        registry.queue_open("main", file_open("/a/one.md"));
        registry.queue_open("main", file_open("/a/two.md"));
        registry.queue_open("w1", file_open("/a/other.md"));

        assert_eq!(
            take_pending_opens(window.clone(), app.state::<WindowRegistry>()),
            vec![file_open("/a/one.md"), file_open("/a/two.md")]
        );
        // Taken once: nothing left to hand over.
        assert!(take_pending_opens(window, app.state::<WindowRegistry>()).is_empty());
        assert_eq!(registry.take_pending("w1"), vec![file_open("/a/other.md")]);
    }

    #[test]
    fn open_all_in_app_grants_and_queues_every_open_of_a_launch() {
        let dir = unique_tmp("open_all");
        let workspace = dir.join("ws");
        std::fs::create_dir_all(&workspace).unwrap();
        let note = dir.join("note.md");
        std::fs::write(&note, "hello").unwrap();
        let root = workspace.to_string_lossy().to_string();
        let path = note.to_string_lossy().to_string();
        let folder_open = PendingOpen {
            kind: OpenKind::Folder,
            path: root.clone(),
        };

        let (app, _window) = app_with_registries();
        let registry = app.state::<WindowRegistry>();
        open_all_in_app(
            app.handle(),
            &registry,
            vec![folder_open.clone(), file_open(&path)],
            "main",
        );

        // Both were granted as backend-observed opens before being queued.
        let grants = app.state::<GrantRegistry>();
        assert!(grants.ensure_workspace(&root).is_ok());
        assert!(grants.ensure_readable(&path).is_ok());
        assert_eq!(
            registry.take_pending("main"),
            vec![folder_open, file_open(&path)]
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn current_window_label_falls_back_to_main() {
        let (app, _window) = app_with_registries();
        assert_eq!(current_window_label(app.handle()), "main");
    }
}
