//! Runtime mutations of an already-built menu: accelerators, enabled state,
//! localized labels, and plugin entries, plus the Tauri commands the frontend
//! calls.

use std::collections::HashMap;

use tauri::{
    menu::{MenuItem, MenuItemBuilder, MenuItemKind, PredefinedMenuItem},
    Manager, Runtime, State,
};

use super::{MenuItemRefs, NativeMenu, PluginMenuItem, PluginMenuSection};
use crate::menu::{
    listable_plugin_menu_entries, may_write_shared_menu_state, plugin_menu_item_id, PluginMenuEntry,
};
use crate::menu_definition::all_set;
use crate::windows_runtime::focused_window_label;

/// Apply user-resolved accelerators to the native menu items. `bindings` maps a
/// command id to a Tauri accelerator string ("CmdOrCtrl+O"); unknown ids are
/// ignored. The frontend resolves defaults + overrides before calling this, so
/// the map is the full source of truth.
#[tauri::command]
pub fn apply_keybindings(
    menu: State<NativeMenu>,
    bindings: HashMap<String, String>,
) -> Result<(), String> {
    for (entry, item) in &menu.0.lock().unwrap().items {
        if let Some(accelerator) = bindings.get(&entry.id) {
            match item {
                MenuItemKind::MenuItem(item) => item.set_accelerator(Some(accelerator)),
                MenuItemKind::Check(item) => item.set_accelerator(Some(accelerator)),
                _ => Ok(()),
            }
            .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Apply the frontend's flags to every item that names one. Errors from
/// individual items are propagated as strings so the command can surface them.
pub fn apply_menu_state<R: Runtime>(
    refs: &MenuItemRefs<R>,
    flags: &HashMap<String, bool>,
) -> Result<(), String> {
    let s = |e: tauri::Error| e.to_string();
    let is_set = |flag: &str| flags.get(flag).copied().unwrap_or_default();
    for (entry, item) in &refs.items {
        if !entry.enabled.is_empty() {
            let enabled = all_set(&entry.enabled, flags);
            match item {
                MenuItemKind::MenuItem(item) => item.set_enabled(enabled),
                MenuItemKind::Check(item) => item.set_enabled(enabled),
                _ => Ok(()),
            }
            .map_err(s)?;
        }
        if let (Some(flag), MenuItemKind::Check(item)) = (&entry.checked, item) {
            item.set_checked(is_set(flag)).map_err(s)?;
        }
    }
    for section in &refs.plugins {
        let menu_enabled = all_set(&section.slot.enabled, flags);
        for entry in &section.items {
            let enabled = menu_enabled && (!entry.requires_workspace || is_set("hasWorkspace"));
            entry.item.set_enabled(enabled).map_err(s)?;
        }
    }
    Ok(())
}

/// Rebuild one menu's plugin section right after its anchor. New items start
/// disabled where a flag decides; the caller's next state push settles them.
fn replace_plugin_items<R: Runtime>(
    window: &tauri::WebviewWindow<R>,
    section: &mut PluginMenuSection<R>,
    entries: &[PluginMenuEntry],
) -> Result<(), String> {
    let s = |e: tauri::Error| e.to_string();
    let submenu = &section.submenu;
    // The handles are forgotten even when a native removal fails, so one
    // stuck item cannot block every later update.
    if let Some(separator) = section.separator.take() {
        let _ = submenu.remove(&separator);
    }
    for entry in std::mem::take(&mut section.items) {
        let _ = submenu.remove(&entry.item);
    }
    if entries.is_empty() {
        return Ok(());
    }

    let items = submenu.items().map_err(s)?;
    let start = items
        .iter()
        .position(|item| item.id() == &section.anchor)
        .map_or(items.len(), |at| at + 1);
    let separator = PredefinedMenuItem::separator(window).map_err(s)?;
    submenu.insert(&separator, start).map_err(s)?;
    section.separator = Some(separator);

    for (offset, entry) in entries.iter().enumerate() {
        let id = plugin_menu_item_id(&section.slot.plugins, &entry.key);
        let add = |accelerator: Option<&String>| -> tauri::Result<MenuItem<R>> {
            // A lone `&` would mark a mnemonic instead of showing.
            let builder = MenuItemBuilder::with_id(&id, entry.label.replace('&', "&&"));
            let item = match accelerator {
                Some(accelerator) => builder.accelerator(accelerator).build(window),
                None => builder.build(window),
            }?;
            submenu.insert(&item, start + 1 + offset)?;
            Ok(item)
        };
        // An accelerator the platform refuses costs the item its shortcut, not
        // its place in the menu.
        let item = match add(entry.accelerator.as_ref()) {
            Err(_) if entry.accelerator.is_some() => add(None),
            added => added,
        }
        .map_err(s)?;
        section.items.push(PluginMenuItem {
            item,
            requires_workspace: entry.requires_workspace,
        });
    }
    Ok(())
}

/// Plugin exporters go after the built-in formats in File > Export, and
/// plugin commands after New Workspace in File or after Toggle Edit Mode in
/// View, as their `menu` names; `menu.json` places the slots. Picking one emits
/// `menu-plugin-item` with its menu and key. Returns how many entries were
/// refused (see `listable_plugin_menu_entries`); the rest are listed.
#[tauri::command]
pub fn set_plugin_menu_items(
    window: tauri::WebviewWindow,
    menu: State<NativeMenu>,
    entries: HashMap<String, Vec<PluginMenuEntry>>,
) -> Result<usize, String> {
    let mut entries = entries;
    let mut refused = 0;
    let mut refs = menu.0.lock().unwrap();
    for section in &mut refs.plugins {
        let offered = entries.remove(&section.slot.plugins).unwrap_or_default();
        let (listed, over) = listable_plugin_menu_entries(offered);
        refused += over;
        replace_plugin_items(&window, section, &listed)?;
    }
    let flags = refs.flags.clone();
    apply_menu_state(&refs, &flags)?;
    Ok(refused)
}

#[tauri::command]
pub fn set_menu_state(
    window: tauri::WebviewWindow,
    menu: State<NativeMenu>,
    flags: HashMap<String, bool>,
) -> Result<(), String> {
    let focused = focused_window_label(window.app_handle());
    if !may_write_shared_menu_state(window.label(), focused.as_deref()) {
        return Ok(());
    }
    let mut refs = menu.0.lock().unwrap();
    refs.flags = flags;
    apply_menu_state(&refs, &refs.flags)
}

/// Re-label every item and submenu title in place, so item handles and
/// accelerators stay valid. `labels` is the frontend's `menu` translations.
#[tauri::command]
pub fn set_menu_labels(
    menu: State<NativeMenu>,
    labels: HashMap<String, String>,
) -> Result<(), String> {
    let refs = menu.0.lock().unwrap();
    for (label, submenu) in &refs.submenus {
        if let Some(text) = labels.get(*label) {
            submenu.set_text(text).map_err(|e| e.to_string())?;
        }
    }
    for (entry, item) in &refs.items {
        if let Some(text) = labels.get(&entry.label) {
            match item {
                MenuItemKind::MenuItem(item) => item.set_text(text),
                MenuItemKind::Check(item) => item.set_text(text),
                _ => Ok(()),
            }
            .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}
