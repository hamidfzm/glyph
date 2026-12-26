//! Construction of the native menu tree from [`crate::menu_definition`].

use std::collections::HashMap;

use tauri::{
    menu::{
        AboutMetadataBuilder, CheckMenuItemBuilder, Menu, MenuItemBuilder, MenuItemKind,
        PredefinedMenuItem, Submenu,
    },
    AppHandle, Runtime,
};

use super::{MenuItemRefs, PluginMenuSection};
use crate::menu_definition::{english, ItemEntry, MenuEntry, OnlyIn, Predefined, SubmenuEntry};

pub fn build_menu<R: Runtime>(handle: &AppHandle<R>) -> tauri::Result<(Menu<R>, MenuItemRefs<R>)> {
    let mut refs = MenuItemRefs {
        items: Vec::new(),
        submenus: Vec::new(),
        plugins: Vec::new(),
        flags: HashMap::new(),
    };
    let menu = Menu::new(handle)?;
    for entry in crate::menu_definition::MENUS
        .iter()
        .filter(|entry| entry.on != Some(OnlyIn::App))
    {
        menu.append(&build_submenu(handle, entry, &mut refs)?)?;
    }
    Ok((menu, refs))
}

fn build_submenu<R: Runtime>(
    handle: &AppHandle<R>,
    definition: &'static SubmenuEntry,
    refs: &mut MenuItemRefs<R>,
) -> tauri::Result<Submenu<R>> {
    let submenu = Submenu::new(handle, english(&definition.label), true)?;
    for entry in definition.items.iter().filter(|entry| entry.is_native()) {
        match entry {
            MenuEntry::Submenu(child) => submenu.append(&build_submenu(handle, child, refs)?)?,
            MenuEntry::Predefined(entry) => {
                submenu.append(&build_predefined(handle, entry.predefined)?)?;
            }
            MenuEntry::Item(entry) => {
                let item = build_item(handle, entry)?;
                submenu.append(&item)?;
                refs.items.push((entry, item));
            }
            // A slot opening its menu would have nothing to sit under.
            MenuEntry::Plugins(slot) => {
                if let Some(anchor) = submenu.items()?.last() {
                    refs.plugins.push(PluginMenuSection {
                        slot,
                        submenu: submenu.clone(),
                        anchor: anchor.id().clone(),
                        separator: None,
                        items: Vec::new(),
                    });
                }
            }
        }
    }
    // Debug binaries only, so release builds offer no developer tools.
    #[cfg(debug_assertions)]
    if definition.label == "view" {
        submenu.append(&PredefinedMenuItem::separator(handle)?)?;
        submenu.append(
            &MenuItemBuilder::with_id("toggle-devtools", "Toggle Developer Tools")
                .accelerator("CmdOrCtrl+Shift+I")
                .build(handle)?,
        )?;
    }
    refs.submenus.push((&definition.label, submenu.clone()));
    Ok(submenu)
}

fn build_item<R: Runtime>(
    handle: &AppHandle<R>,
    entry: &ItemEntry,
) -> tauri::Result<MenuItemKind<R>> {
    let text = english(&entry.label);
    if entry.checked.is_some() {
        let mut builder = CheckMenuItemBuilder::with_id(&entry.id, text);
        if let Some(accelerator) = &entry.accelerator {
            builder = builder.accelerator(accelerator);
        }
        return Ok(MenuItemKind::Check(builder.build(handle)?));
    }
    let mut builder = MenuItemBuilder::with_id(&entry.id, text);
    if let Some(accelerator) = &entry.accelerator {
        builder = builder.accelerator(accelerator);
    }
    Ok(MenuItemKind::MenuItem(builder.build(handle)?))
}

/// macOS routes Cmd+X/C/V/A to the WebView through the edit items' key
/// equivalents, so a missing item silently kills the shortcut in the editor.
/// Undo and redo stay out of `menu.json`: the editor owns Cmd+Z through its own
/// history, and a native item would claim the key equivalent from it.
fn build_predefined<R: Runtime>(
    handle: &AppHandle<R>,
    kind: Predefined,
) -> tauri::Result<PredefinedMenuItem<R>> {
    match kind {
        Predefined::Separator => PredefinedMenuItem::separator(handle),
        Predefined::Services => PredefinedMenuItem::services(handle, None),
        Predefined::Hide => PredefinedMenuItem::hide(handle, None),
        Predefined::HideOthers => PredefinedMenuItem::hide_others(handle, None),
        Predefined::ShowAll => PredefinedMenuItem::show_all(handle, None),
        Predefined::Quit => PredefinedMenuItem::quit(handle, None),
        Predefined::Cut => PredefinedMenuItem::cut(handle, None),
        Predefined::Copy => PredefinedMenuItem::copy(handle, None),
        Predefined::Paste => PredefinedMenuItem::paste(handle, None),
        Predefined::SelectAll => PredefinedMenuItem::select_all(handle, None),
        Predefined::Fullscreen => PredefinedMenuItem::fullscreen(handle, None),
        Predefined::About => PredefinedMenuItem::about(
            handle,
            None,
            Some(
                AboutMetadataBuilder::new()
                    .name(Some("Glyph"))
                    .version(Some(env!("CARGO_PKG_VERSION")))
                    .comments(Some("A modern, cross-platform markdown viewer"))
                    .website(Some("https://github.com/hamidfzm/glyph"))
                    .license(Some("MIT"))
                    .build(),
            ),
        ),
    }
}

// Windows only: muda needs GTK's main thread on Linux, and CI runs no tests on
// macOS, so this is where the native tree is built by a test at all.
#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use crate::menu_definition::MENUS;
    use crate::menu_runtime::apply::apply_menu_state;
    use std::collections::HashMap;
    use tauri::test::{mock_app, MockRuntime};

    fn built() -> (
        tauri::App<MockRuntime>,
        Menu<MockRuntime>,
        MenuItemRefs<MockRuntime>,
    ) {
        let app = mock_app();
        let (menu, refs) = build_menu(app.handle()).unwrap();
        (app, menu, refs)
    }

    #[test]
    fn the_native_menu_lists_what_the_definition_does() {
        let (_app, menu, refs) = built();
        let titles: Vec<String> = menu
            .items()
            .unwrap()
            .iter()
            .map(|item| item.as_submenu().unwrap().text().unwrap())
            .collect();
        assert_eq!(titles, ["Glyph", "File", "Edit", "View", "AI", "Help"]);

        let (_, file) = refs.submenus.iter().find(|(l, _)| *l == "file").unwrap();
        let file_entries = MENUS.iter().find(|menu| menu.label == "file").unwrap();
        let listed = file_entries
            .items
            .iter()
            .filter(|entry| entry.is_native() && !matches!(entry, MenuEntry::Plugins(_)))
            .count();
        assert_eq!(file.items().unwrap().len(), listed);
        assert_eq!(refs.plugins.len(), 3);
    }

    #[test]
    fn state_reaches_every_item_that_names_a_flag() {
        let (_app, _menu, refs) = built();
        let item = |id: &str| &refs.items.iter().find(|(e, _)| e.id == id).unwrap().1;
        let is_enabled = |id: &str| item(id).as_menuitem().unwrap().is_enabled().unwrap();
        let is_checked = || {
            let auto_save = item("toggle-auto-save").as_check_menuitem().unwrap();
            auto_save.is_checked().unwrap()
        };

        apply_menu_state(&refs, &HashMap::new()).unwrap();
        assert!(is_enabled("open"));
        assert!(!is_enabled("export-pdf"));
        assert!(!is_checked());

        let flags = ["hasFile", "autoSave"].map(|flag| (flag.to_string(), true));
        apply_menu_state(&refs, &HashMap::from(flags)).unwrap();
        assert!(is_enabled("export-pdf"));
        assert!(!is_enabled("export-website"));
        assert!(is_checked());
    }
}
