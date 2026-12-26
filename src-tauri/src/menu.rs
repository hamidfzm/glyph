// Pure menu-action plumbing. Everything in this file is independent of the
// Tauri runtime: `MenuAction` is plain data, `menu_action_for_id` is a pure
// `&str -> Option<MenuAction>` mapping, `dispatch_menu_action` is generic
// over `tauri::Runtime` so it can be driven by `tauri::test::MockRuntime`, and
// the `MenuRegistry` lookup and teardown rules are generic over what they hold.
//
// The runtime-bound half (build_menu / apply_menu_state / handle_menu_event)
// lives in [`crate::menu_runtime`] and is excluded from codecov. We re-export
// the surface here so callers can write `menu::build_menu(...)` and don't have
// to know about the split.

pub use crate::menu_runtime::{
    apply_menu_state, build_menu, handle_menu_event, MenuRegistry, MenuStateFlags,
};

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};

/// The menu refs serving window `label`: its own (Windows), else the shared
/// app menu's, held under `main`.
pub fn refs_for_window<'a, T>(refs: &'a HashMap<String, T>, label: &str) -> Option<&'a T> {
    refs.get(label).or_else(|| refs.get("main"))
}

/// [`refs_for_window`], for a caller that changes the refs it finds.
pub fn refs_for_window_mut<'a, T>(
    refs: &'a mut HashMap<String, T>,
    label: &str,
) -> Option<&'a mut T> {
    let key = if refs.contains_key(label) {
        label
    } else {
        "main"
    };
    refs.get_mut(key)
}

/// Drop a destroyed window's menu refs. A shared app menu's refs serve every
/// window, so without per-window menus they outlive all of them.
pub fn forget_window_refs<T>(refs: &mut HashMap<String, T>, label: &str, per_window_menus: bool) {
    if per_window_menus {
        refs.remove(label);
    }
}

/// Whether window `label` may write a shared app menu's enabled state. The
/// menu mirrors the focused window, which re-sends its state on gaining focus.
pub fn may_write_shared_menu_state(label: &str, focused: Option<&str>) -> bool {
    match focused {
        Some(focused) => focused == label,
        None => true,
    }
}

/// Native menus that list plugin contributions: exporters under File > Export,
/// and commands under File or View as their `menu` names.
const PLUGIN_MENUS: [&str; 3] = ["export", "view", "file"];
/// Caps on what `set_plugin_menu_items` lists from the renderer, per menu.
pub const MAX_PLUGIN_MENU_ITEMS: usize = 32;
pub const MAX_PLUGIN_MENU_LABEL: usize = 100;
const MAX_PLUGIN_MENU_KEY: usize = 128;

/// One plugin contribution to list. `key` comes back in `menu-plugin-item`
/// when the item is picked, so the frontend runs that contribution and not
/// whatever sits at the same position by then.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginMenuEntry {
    pub key: String,
    pub label: String,
    /// Shown beside the label and, where the platform delivers menu
    /// accelerators, what triggers the item.
    #[serde(default)]
    pub accelerator: Option<String>,
    /// The item is enabled only while a workspace is open.
    #[serde(default)]
    pub requires_workspace: bool,
}

impl PluginMenuEntry {
    /// Whether the item is enabled when listed: its menu's own condition must
    /// hold, and a workspace must be open if it needs one.
    pub fn starts_enabled(&self, menu_enabled: bool, has_workspace: bool) -> bool {
        menu_enabled && (!self.requires_workspace || has_workspace)
    }

    fn is_listable(&self) -> bool {
        let key_fits = !self.key.is_empty() && self.key.len() <= MAX_PLUGIN_MENU_KEY;
        let label_fits =
            !self.label.trim().is_empty() && self.label.chars().count() <= MAX_PLUGIN_MENU_LABEL;
        // A tab fakes an accelerator column and a NUL cuts the label short.
        let label_is_plain = !self.label.chars().any(char::is_control);
        key_fits && label_fits && label_is_plain
    }
}

/// The entries fit to list, and how many were refused. The renderer is
/// untrusted, and one plugin's bad label must not cost the others their items.
pub fn listable_plugin_menu_entries(
    entries: Vec<PluginMenuEntry>,
) -> (Vec<PluginMenuEntry>, usize) {
    let offered = entries.len();
    let listed: Vec<PluginMenuEntry> = entries
        .into_iter()
        .filter(PluginMenuEntry::is_listable)
        .take(MAX_PLUGIN_MENU_ITEMS)
        .collect();
    let refused = offered - listed.len();
    (listed, refused)
}

/// What a native menu item id maps to. `Emit` forwards an event (with an
/// optional string payload) to the frontend; `CloseWindow` closes the window
/// whose menu was used; `ToggleDevTools` (debug builds only) toggles the
/// WebView's DevTools panel. Returning `None` from [`menu_action_for_id`] means
/// the id isn't recognised, so `handle_menu_event` is a no-op.
#[derive(Debug, PartialEq, Eq)]
pub enum MenuAction {
    Emit {
        event: &'static str,
        payload: Option<&'static str>,
    },
    CloseWindow,
    /// The plugin item of `menu` listed under `key`; the frontend owns what it runs.
    PluginItem {
        menu: &'static str,
        key: String,
    },
    #[cfg(debug_assertions)]
    ToggleDevTools,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PluginItemEvent {
    menu: &'static str,
    key: String,
}

/// Id of the plugin item listed under `key` in `menu`. The key is hex-encoded
/// so any string is a safe id (`:` would read as a window prefix).
pub fn plugin_menu_item_id(menu: &str, key: &str) -> String {
    let hex: String = key.bytes().map(|byte| format!("{byte:02x}")).collect();
    format!("plugin-{menu}-{hex}")
}

fn decode_hex(hex: &str) -> Option<String> {
    let is_hex = hex.len().is_multiple_of(2) && hex.bytes().all(|b| b.is_ascii_hexdigit());
    if hex.is_empty() || !is_hex {
        return None;
    }
    let bytes = (0..hex.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(&hex[at..at + 2], 16).ok())
        .collect::<Option<Vec<u8>>>()?;
    String::from_utf8(bytes).ok()
}

fn plugin_menu_action(id: &str) -> Option<MenuAction> {
    let (menu, hex) = id.strip_prefix("plugin-")?.split_once('-')?;
    let menu = PLUGIN_MENUS.into_iter().find(|m| *m == menu)?;
    Some(MenuAction::PluginItem {
        menu,
        key: decode_hex(hex)?,
    })
}

/// Split a menu item id into its owning-window label and base id. Per-window
/// menus (Windows) build ids like "w1:close-tab" so events route to the owning
/// window without relying on focus; bare ids (shared app menu on macOS/Linux)
/// return None and the caller falls back to the focused window.
pub fn parse_menu_id(id: &str) -> (Option<&str>, &str) {
    match id.split_once(':') {
        Some((label, base)) => (Some(label), base),
        None => (None, id),
    }
}

/// Pure mapping from a native menu item id to the action `handle_menu_event`
/// should perform. Split out so each arm is unit-testable without spinning up
/// a Tauri runtime.
pub fn menu_action_for_id(id: &str) -> Option<MenuAction> {
    if let Some(action) = plugin_menu_action(id) {
        return Some(action);
    }
    let emit = |event| {
        Some(MenuAction::Emit {
            event,
            payload: None,
        })
    };
    match id {
        "new" => emit("menu-new"),
        "open" => emit("menu-open-file"),
        "open-folder" => emit("menu-open-folder"),
        "save" => emit("menu-save"),
        "toggle-auto-save" => emit("menu-toggle-auto-save"),
        "new-workspace" => emit("menu-new-workspace"),
        "close-tab" => emit("menu-close-tab"),
        "close-workspace" => emit("menu-close-workspace"),
        "reset-view" => emit("menu-reset-view"),
        "print" => emit("menu-print"),
        "export-html" => emit("menu-export-html"),
        "export-docx" => emit("menu-export-docx"),
        "export-epub" => emit("menu-export-epub"),
        "export-pdf" => emit("menu-export-pdf"),
        "export-website" => emit("menu-export-website"),
        "copy-share-link" => emit("menu-copy-share-link"),
        "workspace-settings" => emit("menu-workspace-settings"),
        "close" => Some(MenuAction::CloseWindow),
        "toggle-files-sidebar" => emit("menu-toggle-files-sidebar"),
        "toggle-outline-sidebar" => emit("menu-toggle-outline-sidebar"),
        "toggle-focus-mode" => emit("menu-toggle-focus-mode"),
        "open-command-palette" => emit("menu-open-command-palette"),
        "open-settings" => emit("menu-open-settings"),
        "manage-plugins" => emit("menu-manage-plugins"),
        "ai-chat" => emit("menu-ai-chat"),
        "ai-summarize" => Some(MenuAction::Emit {
            event: "menu-ai-action",
            payload: Some("summarize"),
        }),
        "ai-explain" => Some(MenuAction::Emit {
            event: "menu-ai-action",
            payload: Some("explain"),
        }),
        "ai-simplify" => Some(MenuAction::Emit {
            event: "menu-ai-action",
            payload: Some("simplify"),
        }),
        "ai-read-aloud" => emit("menu-ai-read-aloud"),
        "zoom-in" => emit("menu-zoom-in"),
        "zoom-out" => emit("menu-zoom-out"),
        "actual-size" => emit("menu-zoom-reset"),
        "find" => emit("menu-find"),
        "search-workspace" => emit("menu-search-workspace"),
        "toggle-edit" => emit("menu-toggle-edit"),
        "documentation" => emit("menu-documentation"),
        "release-notes" => emit("menu-release-notes"),
        "report-issue" => emit("menu-report-issue"),
        #[cfg(debug_assertions)]
        "toggle-devtools" => Some(MenuAction::ToggleDevTools),
        _ => None,
    }
}

/// Dispatch a resolved [`MenuAction`] against an `AppHandle`, targeting the
/// window whose menu was used (`window_label`). Split out from
/// `handle_menu_event` (in `menu_runtime`) so it can be unit-tested with
/// `tauri::test::MockRuntime` — `MenuEvent` itself has no public constructor.
pub fn dispatch_menu_action<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    window_label: &str,
    action: MenuAction,
) {
    match action {
        MenuAction::Emit { event, payload } => {
            // emit_to targets just this window; a plain app.emit would broadcast
            // to every window in Tauri v2, firing the action in all of them.
            let _ = app.emit_to(window_label, event, payload);
        }
        MenuAction::CloseWindow => {
            if let Some(window) = app.get_webview_window(window_label) {
                let _ = window.close();
            }
        }
        MenuAction::PluginItem { menu, key } => {
            let _ = app.emit_to(
                window_label,
                "menu-plugin-item",
                PluginItemEvent { menu, key },
            );
        }
        #[cfg(debug_assertions)]
        MenuAction::ToggleDevTools => {
            if let Some(window) = app.get_webview_window(window_label) {
                if window.is_devtools_open() {
                    window.close_devtools();
                } else {
                    window.open_devtools();
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn emit(event: &'static str) -> MenuAction {
        MenuAction::Emit {
            event,
            payload: None,
        }
    }

    fn emit_with(event: &'static str, payload: &'static str) -> MenuAction {
        MenuAction::Emit {
            event,
            payload: Some(payload),
        }
    }

    fn entry(key: &str, label: &str) -> PluginMenuEntry {
        PluginMenuEntry {
            key: key.to_string(),
            label: label.to_string(),
            accelerator: None,
            requires_workspace: false,
        }
    }

    #[test]
    fn a_plugin_menu_entry_reads_its_optional_fields_from_camel_case() {
        let plain: PluginMenuEntry = serde_json::from_str(r#"{"key":"k","label":"L"}"#).unwrap();
        assert_eq!(plain, entry("k", "L"));

        let full: PluginMenuEntry = serde_json::from_str(
            r#"{"key":"k","label":"L","accelerator":"CmdOrCtrl+Shift+T","requiresWorkspace":true}"#,
        )
        .unwrap();
        assert_eq!(full.accelerator.as_deref(), Some("CmdOrCtrl+Shift+T"));
        assert!(full.requires_workspace);
    }

    #[test]
    fn a_plugin_menu_entry_starts_enabled_only_when_its_conditions_hold() {
        let anywhere = entry("k", "L");
        assert!(anywhere.starts_enabled(true, false));
        assert!(!anywhere.starts_enabled(false, true));

        let in_workspace = PluginMenuEntry {
            requires_workspace: true,
            ..entry("k", "L")
        };
        assert!(in_workspace.starts_enabled(true, true));
        assert!(!in_workspace.starts_enabled(true, false));
        assert!(!in_workspace.starts_enabled(false, true));
    }

    #[test]
    fn plugin_item_ids_round_trip_any_key() {
        assert_eq!(
            menu_action_for_id(&plugin_menu_item_id("file", "notes.today")),
            Some(MenuAction::PluginItem {
                menu: "file",
                key: "notes.today".to_string()
            })
        );
        for key in ["slides.revealjs", "w1:odd key/é", "-"] {
            let id = plugin_menu_item_id("export", key);
            assert_eq!(parse_menu_id(&id), (None, id.as_str()), "{key}");
            assert_eq!(
                menu_action_for_id(&id),
                Some(MenuAction::PluginItem {
                    menu: "export",
                    key: key.to_string()
                })
            );
        }
        assert_eq!(
            menu_action_for_id(&plugin_menu_item_id("view", "slides.start")),
            Some(MenuAction::PluginItem {
                menu: "view",
                key: "slides.start".to_string()
            })
        );
    }

    #[test]
    fn malformed_plugin_item_ids_return_none() {
        for id in [
            "plugin-export-",
            "plugin-export-6",
            "plugin-export-zz",
            "plugin-export-+f",
            "plugin-export-ff",
            "plugin-help-61",
            "plugin-export",
            "plugin-",
        ] {
            assert!(menu_action_for_id(id).is_none(), "{id}");
        }
    }

    #[test]
    fn plugin_menu_entries_within_the_caps_are_all_listed() {
        let entries = vec![entry("slides", "Slides (reveal.js)"); MAX_PLUGIN_MENU_ITEMS];
        assert_eq!(listable_plugin_menu_entries(entries.clone()), (entries, 0));
        assert_eq!(listable_plugin_menu_entries(Vec::new()), (Vec::new(), 0));
        let longest = vec![entry(
            &"k".repeat(MAX_PLUGIN_MENU_KEY),
            &"x".repeat(MAX_PLUGIN_MENU_LABEL),
        )];
        assert_eq!(listable_plugin_menu_entries(longest.clone()), (longest, 0));
    }

    #[test]
    fn a_bad_plugin_menu_entry_is_refused_without_costing_the_rest() {
        let good = entry("good", "Q&A deck");
        let offered = vec![
            entry("empty", ""),
            entry("blank", "   "),
            entry("long", &"x".repeat(MAX_PLUGIN_MENU_LABEL + 1)),
            // Trimming must not hide length: the raw label is what gets listed.
            entry("padded", &format!("x{}", " ".repeat(MAX_PLUGIN_MENU_LABEL))),
            entry("tab", &format!("Save{}Ctrl+S", char::from(9))),
            entry("nul", &format!("Sli{}des", char::from(0))),
            entry("", "No key"),
            entry(&"k".repeat(MAX_PLUGIN_MENU_KEY + 1), "Long key"),
            good.clone(),
        ];
        assert_eq!(listable_plugin_menu_entries(offered), (vec![good], 8));
    }

    #[test]
    fn plugin_menu_entries_beyond_the_item_cap_are_refused() {
        let offered = vec![entry("item", "Item"); MAX_PLUGIN_MENU_ITEMS + 3];
        let (listed, refused) = listable_plugin_menu_entries(offered);
        assert_eq!(listed.len(), MAX_PLUGIN_MENU_ITEMS);
        assert_eq!(refused, 3);
    }

    /// A registry whose entries are named after the window that owns them.
    fn registry(labels: &[&'static str]) -> HashMap<String, &'static str> {
        labels.iter().map(|l| (l.to_string(), *l)).collect()
    }

    #[test]
    fn shared_menu_refs_outlive_the_main_window() {
        // macOS/Linux: the one app menu still serves the windows left open.
        let mut refs = registry(&["main"]);
        forget_window_refs(&mut refs, "main", false);

        assert_eq!(refs_for_window(&refs, "w1"), Some(&"main"));
    }

    #[test]
    fn per_window_menu_refs_are_dropped_with_their_window() {
        // Windows: each window owns its menu, so its refs die with it.
        let mut refs = registry(&["main", "w1"]);
        forget_window_refs(&mut refs, "main", true);

        assert_eq!(refs_for_window(&refs, "main"), None);
        assert_eq!(refs_for_window(&refs, "w1"), Some(&"w1"));
    }

    #[test]
    fn closing_a_spawned_window_keeps_the_main_window_s_menu_refs() {
        // Windows: only w1's refs go, so its label now resolves to main's.
        let mut refs = registry(&["main", "w1"]);
        forget_window_refs(&mut refs, "w1", true);

        assert_eq!(refs_for_window(&refs, "w1"), Some(&"main"));
    }

    #[test]
    fn refs_to_change_resolve_like_refs_to_read() {
        let mut refs = registry(&["main", "w1"]);
        assert_eq!(refs_for_window_mut(&mut refs, "w1"), Some(&mut "w1"));
        assert_eq!(refs_for_window_mut(&mut refs, "w2"), Some(&mut "main"));

        let mut none: HashMap<String, &'static str> = HashMap::new();
        assert_eq!(refs_for_window_mut(&mut none, "w1"), None);
    }

    #[test]
    fn shared_menu_takes_state_only_from_the_focused_window() {
        // macOS/Linux: a background window (or a late push from the window
        // that just lost focus) must not overwrite the focused window's state.
        assert!(may_write_shared_menu_state("w1", Some("w1")));
        assert!(!may_write_shared_menu_state("main", Some("w1")));
    }

    #[test]
    fn shared_menu_takes_state_from_any_window_while_none_is_focused() {
        // A window pushes on mount, before it is shown and focused.
        assert!(may_write_shared_menu_state("main", None));
    }

    #[test]
    fn unknown_id_returns_none() {
        assert!(menu_action_for_id("not-a-thing").is_none());
        assert!(menu_action_for_id("").is_none());
    }

    #[test]
    fn parse_menu_id_splits_owner_prefixed_ids() {
        // Regression: per-window menus (Windows) embed the owning label so a
        // menu click routes to its own window, not the focused-window guess
        // (focus reads false while the Win32 menu loop is closing, which sent
        // one window's Close Workspace to main).
        assert_eq!(
            parse_menu_id("w1:close-workspace"),
            (Some("w1"), "close-workspace")
        );
        assert_eq!(parse_menu_id("main:open"), (Some("main"), "open"));
        assert_eq!(parse_menu_id("close-tab"), (None, "close-tab"));
        assert_eq!(parse_menu_id(""), (None, ""));
    }

    #[test]
    fn file_menu_ids_emit_their_events() {
        assert_eq!(menu_action_for_id("open"), Some(emit("menu-open-file")));
        assert_eq!(
            menu_action_for_id("open-folder"),
            Some(emit("menu-open-folder"))
        );
        assert_eq!(menu_action_for_id("new"), Some(emit("menu-new")));
        assert_eq!(menu_action_for_id("save"), Some(emit("menu-save")));
        assert_eq!(
            menu_action_for_id("toggle-auto-save"),
            Some(emit("menu-toggle-auto-save"))
        );
        assert_eq!(
            menu_action_for_id("new-workspace"),
            Some(emit("menu-new-workspace"))
        );
        assert_eq!(
            menu_action_for_id("close-tab"),
            Some(emit("menu-close-tab"))
        );
        assert_eq!(
            menu_action_for_id("close-workspace"),
            Some(emit("menu-close-workspace"))
        );
        assert_eq!(
            menu_action_for_id("reset-view"),
            Some(emit("menu-reset-view"))
        );
        assert_eq!(menu_action_for_id("print"), Some(emit("menu-print")));
        assert_eq!(
            menu_action_for_id("open-settings"),
            Some(emit("menu-open-settings"))
        );
        assert_eq!(
            menu_action_for_id("manage-plugins"),
            Some(emit("menu-manage-plugins"))
        );
    }

    #[test]
    fn export_ids_emit_their_events() {
        assert_eq!(
            menu_action_for_id("export-html"),
            Some(emit("menu-export-html"))
        );
        assert_eq!(
            menu_action_for_id("export-docx"),
            Some(emit("menu-export-docx"))
        );
        assert_eq!(
            menu_action_for_id("export-epub"),
            Some(emit("menu-export-epub"))
        );
        assert_eq!(
            menu_action_for_id("export-pdf"),
            Some(emit("menu-export-pdf"))
        );
        assert_eq!(
            menu_action_for_id("export-website"),
            Some(emit("menu-export-website"))
        );
        assert_eq!(
            menu_action_for_id("copy-share-link"),
            Some(emit("menu-copy-share-link"))
        );
        assert_eq!(
            menu_action_for_id("workspace-settings"),
            Some(emit("menu-workspace-settings"))
        );
    }

    #[test]
    fn close_window_id_returns_close_window_action() {
        assert_eq!(menu_action_for_id("close"), Some(MenuAction::CloseWindow));
    }

    #[cfg(debug_assertions)]
    #[test]
    fn toggle_devtools_id_returns_toggle_devtools_action() {
        assert_eq!(
            menu_action_for_id("toggle-devtools"),
            Some(MenuAction::ToggleDevTools)
        );
    }

    #[test]
    fn view_menu_ids_emit_their_events() {
        assert_eq!(
            menu_action_for_id("toggle-files-sidebar"),
            Some(emit("menu-toggle-files-sidebar"))
        );
        assert_eq!(
            menu_action_for_id("toggle-outline-sidebar"),
            Some(emit("menu-toggle-outline-sidebar"))
        );
        assert_eq!(
            menu_action_for_id("toggle-focus-mode"),
            Some(emit("menu-toggle-focus-mode"))
        );
        assert_eq!(
            menu_action_for_id("open-command-palette"),
            Some(emit("menu-open-command-palette"))
        );
        assert_eq!(menu_action_for_id("zoom-in"), Some(emit("menu-zoom-in")));
        assert_eq!(menu_action_for_id("zoom-out"), Some(emit("menu-zoom-out")));
        assert_eq!(
            menu_action_for_id("actual-size"),
            Some(emit("menu-zoom-reset"))
        );
        assert_eq!(menu_action_for_id("find"), Some(emit("menu-find")));
        assert_eq!(
            menu_action_for_id("search-workspace"),
            Some(emit("menu-search-workspace"))
        );
        assert_eq!(
            menu_action_for_id("toggle-edit"),
            Some(emit("menu-toggle-edit"))
        );
    }

    #[test]
    fn ai_action_ids_emit_with_their_payload() {
        assert_eq!(menu_action_for_id("ai-chat"), Some(emit("menu-ai-chat")));
        assert_eq!(
            menu_action_for_id("ai-summarize"),
            Some(emit_with("menu-ai-action", "summarize"))
        );
        assert_eq!(
            menu_action_for_id("ai-explain"),
            Some(emit_with("menu-ai-action", "explain"))
        );
        assert_eq!(
            menu_action_for_id("ai-simplify"),
            Some(emit_with("menu-ai-action", "simplify"))
        );
        assert_eq!(
            menu_action_for_id("ai-read-aloud"),
            Some(emit("menu-ai-read-aloud"))
        );
    }

    #[test]
    fn help_menu_ids_emit_their_events() {
        assert_eq!(
            menu_action_for_id("documentation"),
            Some(emit("menu-documentation"))
        );
        assert_eq!(
            menu_action_for_id("release-notes"),
            Some(emit("menu-release-notes"))
        );
        assert_eq!(
            menu_action_for_id("report-issue"),
            Some(emit("menu-report-issue"))
        );
    }

    // dispatch_menu_action tests drive the side-effecting half of the menu
    // pipeline. We use tauri::test's MockRuntime so app.emit /
    // app.get_webview_window resolve against an in-memory app instead of a
    // real window manager.
    mod dispatch {
        use super::*;
        use std::sync::{Arc, Mutex};
        use tauri::test::{mock_app, MockRuntime};
        use tauri::{Listener, WebviewWindowBuilder};

        fn capture<L: Listener<MockRuntime>>(
            listener: &L,
            event: &'static str,
        ) -> Arc<Mutex<Vec<String>>> {
            let bucket: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
            let sink = Arc::clone(&bucket);
            listener.listen(event, move |evt| {
                let raw = evt.payload().to_string();
                sink.lock().unwrap().push(raw.trim_matches('"').to_string());
            });
            bucket
        }

        #[test]
        fn emit_action_fires_the_event_with_no_payload() {
            let app = mock_app();
            let win = WebviewWindowBuilder::new(&app, "main", Default::default())
                .build()
                .expect("mock main window should build");
            let handle = app.handle().clone();
            let seen = capture(&win, "menu-open-file");

            dispatch_menu_action(
                &handle,
                "main",
                MenuAction::Emit {
                    event: "menu-open-file",
                    payload: None,
                },
            );
            std::thread::sleep(std::time::Duration::from_millis(50));

            assert_eq!(seen.lock().unwrap().len(), 1);
        }

        #[test]
        fn emit_action_fires_the_event_with_string_payload() {
            let app = mock_app();
            let win = WebviewWindowBuilder::new(&app, "main", Default::default())
                .build()
                .expect("mock main window should build");
            let handle = app.handle().clone();
            let seen = capture(&win, "menu-ai-action");

            dispatch_menu_action(
                &handle,
                "main",
                MenuAction::Emit {
                    event: "menu-ai-action",
                    payload: Some("summarize"),
                },
            );
            std::thread::sleep(std::time::Duration::from_millis(50));

            let seen = seen.lock().unwrap().clone();
            assert_eq!(seen, vec!["summarize".to_string()]);
        }

        #[test]
        fn emit_action_targets_only_the_named_window() {
            // Regression for the multi-window broadcast bug: dispatching to "w1"
            // must reach only w1's listener, never main's — otherwise Close
            // Workspace / Close Tab in one window would fire in every window.
            let app = mock_app();
            let main = WebviewWindowBuilder::new(&app, "main", Default::default())
                .build()
                .expect("mock main window should build");
            let w1 = WebviewWindowBuilder::new(&app, "w1", Default::default())
                .build()
                .expect("mock w1 window should build");
            let handle = app.handle().clone();
            let on_main = capture(&main, "menu-close-workspace");
            let on_w1 = capture(&w1, "menu-close-workspace");

            dispatch_menu_action(
                &handle,
                "w1",
                MenuAction::Emit {
                    event: "menu-close-workspace",
                    payload: None,
                },
            );
            std::thread::sleep(std::time::Duration::from_millis(50));

            assert_eq!(on_w1.lock().unwrap().len(), 1);
            assert_eq!(on_main.lock().unwrap().len(), 0);
        }

        #[test]
        fn plugin_item_action_emits_menu_and_key_to_the_named_window() {
            let app = mock_app();
            let main = WebviewWindowBuilder::new(&app, "main", Default::default())
                .build()
                .expect("mock main window should build");
            let w1 = WebviewWindowBuilder::new(&app, "w1", Default::default())
                .build()
                .expect("mock w1 window should build");
            let handle = app.handle().clone();
            let on_main = capture(&main, "menu-plugin-item");
            let on_w1 = capture(&w1, "menu-plugin-item");

            dispatch_menu_action(
                &handle,
                "w1",
                MenuAction::PluginItem {
                    menu: "view",
                    key: "slides.start".to_string(),
                },
            );
            std::thread::sleep(std::time::Duration::from_millis(50));

            assert_eq!(
                on_w1.lock().unwrap().clone(),
                vec![r#"{"menu":"view","key":"slides.start"}"#.to_string()]
            );
            assert_eq!(on_main.lock().unwrap().len(), 0);
        }

        #[test]
        fn close_window_action_with_no_such_window_is_a_silent_noop() {
            // Plain mock_app() has no matching window; the if-let-Some arm short
            // -circuits without panicking.
            let app = mock_app();
            let handle = app.handle().clone();
            dispatch_menu_action(&handle, "main", MenuAction::CloseWindow);
        }

        #[test]
        fn close_window_action_closes_the_named_window() {
            // Close Window must target the window whose menu was used, not a
            // hardcoded "main": building "w1" and dispatching with "w1" drives
            // the get_webview_window(label) Some arm. We don't assert the
            // post-close manager state because MockRuntime's close() doesn't
            // synchronously drop the registered window; reaching the dispatch
            // path for the named window without panicking is the coverage.
            let app = mock_app();
            WebviewWindowBuilder::new(&app, "w1", Default::default())
                .build()
                .expect("mock w1 window should build");
            let handle = app.handle().clone();
            assert!(handle.get_webview_window("w1").is_some());

            dispatch_menu_action(&handle, "w1", MenuAction::CloseWindow);
        }

        #[cfg(debug_assertions)]
        #[test]
        fn toggle_devtools_with_no_main_window_is_a_silent_noop() {
            let app = mock_app();
            let handle = app.handle().clone();
            dispatch_menu_action(&handle, "main", MenuAction::ToggleDevTools);
        }

        #[cfg(debug_assertions)]
        #[test]
        fn toggle_devtools_opens_devtools_when_a_main_window_exists() {
            // MockRuntime reports is_devtools_open() as false and implements
            // open_devtools() as a no-op, so this drives the open arm. The
            // close arm needs a runtime that reports devtools as open, which
            // the mock can't do.
            let app = mock_app();
            WebviewWindowBuilder::new(&app, "main", Default::default())
                .build()
                .expect("mock main window should build");
            let handle = app.handle().clone();

            dispatch_menu_action(&handle, "main", MenuAction::ToggleDevTools);
        }
    }
}
