//! The app's menus, read from `menu.json`. The native menu (macOS) is built
//! from it here, and the in-app menu (Windows, Linux) reads the same file in
//! `src/lib/appMenu.ts`, so an entry added there reaches both.

use std::collections::HashMap;
use std::sync::LazyLock;

use serde::Deserialize;

/// Which of the two menus an entry is limited to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OnlyIn {
    Macos,
    App,
}

/// An entry of a menu. `label` names a key of the `menu` translations.
#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub enum MenuEntry {
    Submenu(SubmenuEntry),
    Item(ItemEntry),
    Plugins(PluginSlot),
    Predefined(PredefinedEntry),
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SubmenuEntry {
    pub label: String,
    pub items: Vec<MenuEntry>,
    pub on: Option<OnlyIn>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ItemEntry {
    pub id: String,
    pub label: String,
    pub accelerator: Option<String>,
    /// The `menu-*` event that picking the item sends to the frontend.
    pub event: Option<String>,
    pub payload: Option<String>,
    /// The state flags that must all hold for the item to be enabled.
    #[serde(default)]
    pub enabled: Vec<String>,
    /// The state flag a check item shows.
    pub checked: Option<String>,
    pub on: Option<OnlyIn>,
}

/// Where the entries plugins contribute to `plugins` go: behind a separator,
/// after the entry above the slot.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PluginSlot {
    pub plugins: String,
    #[serde(default)]
    pub enabled: Vec<String>,
    pub on: Option<OnlyIn>,
}

/// An entry the platform supplies, words included.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PredefinedEntry {
    pub predefined: Predefined,
    pub on: Option<OnlyIn>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Predefined {
    Separator,
    About,
    Services,
    Hide,
    HideOthers,
    ShowAll,
    Quit,
    Cut,
    Copy,
    Paste,
    SelectAll,
    Fullscreen,
}

impl MenuEntry {
    /// Whether the native menu carries this entry.
    pub fn is_native(&self) -> bool {
        let on = match self {
            Self::Submenu(entry) => entry.on,
            Self::Item(entry) => entry.on,
            Self::Plugins(entry) => entry.on,
            Self::Predefined(entry) => entry.on,
        };
        on != Some(OnlyIn::App)
    }
}

pub static MENUS: LazyLock<Vec<SubmenuEntry>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../menu.json")).expect("menu.json is a valid menu")
});

/// The English words, shown until the frontend pushes the user's language.
static ENGLISH: LazyLock<HashMap<String, String>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../src/locales/en/menu.json"))
        .expect("the English menu translations are a flat map")
});

/// The English text of a label. The app's own name is its own label.
pub fn english(label: &str) -> &str {
    ENGLISH.get(label).map_or(label, String::as_str)
}

/// The item with `id`, wherever it sits.
pub fn find_item(id: &str) -> Option<&'static ItemEntry> {
    fn search(entries: &'static [MenuEntry], id: &str) -> Option<&'static ItemEntry> {
        entries.iter().find_map(|entry| match entry {
            MenuEntry::Item(item) if item.id == id => Some(item),
            MenuEntry::Submenu(submenu) => search(&submenu.items, id),
            _ => None,
        })
    }
    MENUS.iter().find_map(|menu| search(&menu.items, id))
}

/// Whether every flag in `required` is set; one the frontend left out is not.
pub fn all_set(required: &[String], flags: &HashMap<String, bool>) -> bool {
    required
        .iter()
        .all(|flag| flags.get(flag).copied().unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The menu as macOS lists it, one line per entry.
    fn native_outline() -> Vec<String> {
        fn walk(entries: &[MenuEntry], path: &str, out: &mut Vec<String>) {
            for entry in entries.iter().filter(|entry| entry.is_native()) {
                match entry {
                    MenuEntry::Submenu(submenu) => {
                        walk(&submenu.items, &format!("{path}/{}", submenu.label), out);
                    }
                    MenuEntry::Item(item) => out.push(format!("{path}: {}", item.id)),
                    MenuEntry::Plugins(slot) => out.push(format!("{path}: +{}", slot.plugins)),
                    MenuEntry::Predefined(entry) => {
                        out.push(format!("{path}: {:?}", entry.predefined));
                    }
                }
            }
        }
        let mut out = Vec::new();
        for menu in MENUS.iter() {
            walk(&menu.items, &menu.label, &mut out);
        }
        out
    }

    #[test]
    fn macos_lists_settings_in_the_app_menu_and_not_in_file() {
        let outline = native_outline();
        assert!(outline.contains(&"Glyph: open-settings".to_string()));
        assert!(outline.contains(&"Glyph: manage-plugins".to_string()));
        assert!(!outline.contains(&"file: open-settings".to_string()));
        assert!(!outline.contains(&"file: manage-plugins".to_string()));
        assert!(outline.contains(&"view: Fullscreen".to_string()));
        assert!(outline.contains(&"help: About".to_string()));
    }

    #[test]
    fn plugin_slots_follow_the_entries_they_are_documented_after() {
        let outline = native_outline();
        let before = |slot: &str| {
            let at = outline.iter().position(|line| line == slot).unwrap();
            outline[at - 1].clone()
        };
        assert_eq!(before("file: +file"), "file: new-workspace");
        assert_eq!(before("view: +view"), "view: toggle-edit");
        assert_eq!(before("file/export: +export"), "file/export: export-pdf");
    }

    #[test]
    fn every_label_has_english_words() {
        fn labels(entries: &'static [MenuEntry], out: &mut Vec<&'static str>) {
            for entry in entries {
                match entry {
                    MenuEntry::Submenu(submenu) => {
                        out.push(&submenu.label);
                        labels(&submenu.items, out);
                    }
                    MenuEntry::Item(item) => out.push(&item.label),
                    _ => {}
                }
            }
        }
        let mut all = Vec::new();
        for menu in MENUS.iter().filter(|menu| menu.label != "Glyph") {
            all.push(menu.label.as_str());
            labels(&menu.items, &mut all);
        }
        let missing: Vec<_> = all
            .into_iter()
            .filter(|label| !ENGLISH.contains_key(*label))
            .collect();
        assert!(missing.is_empty(), "{missing:?}");
        assert_eq!(english("openFolder"), "Open Folder\u{2026}");
        assert_eq!(english("Glyph"), "Glyph");
    }

    #[test]
    fn an_item_is_enabled_only_while_all_its_flags_hold() {
        let summarize = find_item("ai-summarize").unwrap();
        let flags = |ai: bool, content: bool| {
            HashMap::from([
                ("aiConfigured".to_string(), ai),
                ("hasContent".to_string(), content),
            ])
        };
        assert!(all_set(&summarize.enabled, &flags(true, true)));
        assert!(!all_set(&summarize.enabled, &flags(true, false)));
        assert!(!all_set(&summarize.enabled, &HashMap::new()));
        assert!(all_set(&find_item("new").unwrap().enabled, &HashMap::new()));
    }

    #[test]
    fn items_are_found_at_any_depth() {
        assert_eq!(find_item("export-website").unwrap().label, "exportWebsite");
        assert!(find_item("nope").is_none());
    }
}
