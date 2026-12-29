// Pure menu-action plumbing for the native menu, which only macOS shows.
// `MenuAction` is plain data, `menu_action_for_id` maps an id to it through
// [`crate::menu_definition`], and `dispatch_menu_action` is generic over
// `tauri::Runtime` so it can be driven by `tauri::test::MockRuntime`.
//
// The runtime-bound half (build_menu / apply_menu_state / handle_menu_event)
// lives in [`crate::menu_runtime`] and is excluded from codecov. We re-export
// the surface here so callers can write `menu::build_menu(...)` and don't have
// to know about the split.

pub use crate::menu_runtime::{apply_menu_state, build_menu, handle_menu_event, NativeMenu};

use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};

use crate::menu_definition::find_item;

/// Whether window `label` may write the app menu's enabled state. The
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

/// Id of the plugin item listed under `key` in `menu`.
pub fn plugin_menu_item_id(menu: &str, key: &str) -> String {
    format!("plugin-{menu}-{key}")
}

fn plugin_menu_action(id: &str) -> Option<MenuAction> {
    let (menu, key) = id.strip_prefix("plugin-")?.split_once('-')?;
    let menu = PLUGIN_MENUS.into_iter().find(|m| *m == menu)?;
    (!key.is_empty()).then(|| MenuAction::PluginItem {
        menu,
        key: key.to_string(),
    })
}

/// Pure mapping from a native menu item id to the action `handle_menu_event`
/// should perform.
pub fn menu_action_for_id(id: &str) -> Option<MenuAction> {
    #[cfg(debug_assertions)]
    if id == "toggle-devtools" {
        return Some(MenuAction::ToggleDevTools);
    }
    if id == "close" {
        return Some(MenuAction::CloseWindow);
    }
    plugin_menu_action(id).or_else(|| {
        let item = find_item(id)?;
        Some(MenuAction::Emit {
            event: item.event.as_deref()?,
            payload: item.payload.as_deref(),
        })
    })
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
    use crate::menu_definition::{MenuEntry, MENUS};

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
            "plugin-help-slides",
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

    #[test]
    fn shared_menu_takes_state_only_from_the_focused_window() {
        // A background window (or a late push from the window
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
    fn every_item_does_something() {
        fn check(entries: &'static [MenuEntry]) {
            for entry in entries {
                match entry {
                    MenuEntry::Submenu(submenu) => check(&submenu.items),
                    MenuEntry::Item(item) => {
                        assert!(menu_action_for_id(&item.id).is_some(), "{}", item.id);
                    }
                    _ => {}
                }
            }
        }
        for menu in MENUS.iter() {
            check(&menu.items);
        }
    }

    #[test]
    fn item_ids_emit_their_events() {
        assert_eq!(menu_action_for_id("open"), Some(emit("menu-open-file")));
        assert_eq!(
            menu_action_for_id("actual-size"),
            Some(emit("menu-zoom-reset"))
        );
        // Nested in File > Export.
        assert_eq!(
            menu_action_for_id("export-html"),
            Some(emit("menu-export-html"))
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
