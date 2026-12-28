// The native menu, which only macOS shows: the in-app menu serves Windows and
// Linux (see `crate::menu_definition`). Everything here drives the native menu
// manager or fires inside a Tauri-delivered MenuEvent. The testable halves of
// the pipeline (`MenuAction`, `menu_action_for_id`, `dispatch_menu_action`)
// live in [`crate::menu`] and have direct tests there; this folder is excluded
// from codecov so it doesn't drag the patch coverage down.

pub mod apply;
mod builder;

use std::collections::HashMap;
use std::sync::Mutex;

use tauri::{
    menu::{MenuId, MenuItem, MenuItemKind, PredefinedMenuItem, Submenu},
    Runtime, Wry,
};

use crate::menu::{dispatch_menu_action, menu_action_for_id};
use crate::menu_definition::{ItemEntry, PluginSlot};

// The `#[tauri::command]` entry points stay behind `apply::` so
// `generate_handler!` can reach the items the attribute expands alongside them.
pub use apply::apply_menu_state;
pub use builder::build_menu;

/// Handles to what changes at runtime: accelerators, enabled and checked
/// states, words, and the plugin entries.
pub struct MenuItemRefs<R: Runtime = Wry> {
    items: Vec<(&'static ItemEntry, MenuItemKind<R>)>,
    /// Submenus by label.
    submenus: Vec<(&'static str, Submenu<R>)>,
    plugins: Vec<PluginMenuSection<R>>,
    /// The state last pushed, for plugin entries that arrive after it.
    flags: HashMap<String, bool>,
}

/// One menu's plugin entries, behind a separator that sets them apart from
/// the built-in entries they sit under. Replaced wholesale by
/// `set_plugin_menu_items`.
pub struct PluginMenuSection<R: Runtime = Wry> {
    slot: &'static PluginSlot,
    submenu: Submenu<R>,
    /// The built-in entry the section follows.
    anchor: MenuId,
    separator: Option<PredefinedMenuItem<R>>,
    items: Vec<PluginMenuItem<R>>,
}

pub struct PluginMenuItem<R: Runtime = Wry> {
    item: MenuItem<R>,
    /// Kept enabled only while a workspace is open, by `apply_menu_state`.
    requires_workspace: bool,
}

/// The app menu's handles. One menu serves every window.
pub struct NativeMenu<R: Runtime = Wry>(pub Mutex<MenuItemRefs<R>>);

pub fn handle_menu_event(app: &tauri::AppHandle, event: tauri::menu::MenuEvent) {
    if let Some(action) = menu_action_for_id(event.id().as_ref()) {
        let label = crate::windows_runtime::current_window_label(app);
        dispatch_menu_action(app, &label, action);
    }
}
