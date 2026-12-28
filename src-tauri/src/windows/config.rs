//! What every window is built with.

use tauri::utils::{
    config::{LogicalPosition, WindowConfig},
    TitleBarStyle,
};

/// The window tauri.conf.json declares.
pub const MAIN_WINDOW: &str = "main";

/// Centers the traffic lights in the title row (`--glyph-title-row` in
/// src/styles/title-bar.css).
const TRAFFIC_LIGHTS: LogicalPosition = LogicalPosition { x: 14.0, y: 22.0 };

/// The configuration of the window labelled `label`, from the main window's:
/// one place holds the size, the minimum size and what else windows share.
/// The app draws the title bar itself: under the traffic lights on macOS, which
/// keeps the native frame for them, and with no native frame elsewhere.
pub fn window_config(main: &WindowConfig, label: &str) -> WindowConfig {
    WindowConfig {
        label: label.to_string(),
        // The platform cascades the others, which would cover each other here.
        center: main.center && label == MAIN_WINDOW,
        decorations: cfg!(target_os = "macos"),
        title_bar_style: TitleBarStyle::Overlay,
        hidden_title: true,
        traffic_light_position: Some(TRAFFIC_LIGHTS),
        ..main.clone()
    }
}

/// What the window-state plugin saves and restores. Not visibility: windows
/// are created hidden and revealed by the frontend once it has painted. Not
/// decorations either: a state saved by a version that had a native title bar
/// would bring it back above the app's own.
#[cfg(desktop)]
pub fn restored_state() -> tauri_plugin_window_state::StateFlags {
    use tauri_plugin_window_state::StateFlags;
    StateFlags::all() & !(StateFlags::VISIBLE | StateFlags::DECORATIONS)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri_plugin_window_state::StateFlags;

    fn main_window() -> WindowConfig {
        let raw: serde_json::Value =
            serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        serde_json::from_value(raw["app"]["windows"][0].clone()).unwrap()
    }

    #[test]
    fn every_window_shares_the_main_window_s_sizes() {
        let main = main_window();
        let spawned = window_config(&main, "w1");
        assert_eq!(spawned.label, "w1");
        assert_eq!((spawned.width, spawned.height), (main.width, main.height));
        assert_eq!(spawned.min_width, Some(600.0));
        assert_eq!(spawned.min_height, Some(400.0));
        assert!(!spawned.visible);
    }

    #[test]
    fn only_the_main_window_is_centered() {
        let main = main_window();
        assert!(window_config(&main, MAIN_WINDOW).center);
        assert!(!window_config(&main, "w1").center);
    }

    #[test]
    fn only_macos_draws_a_native_title_bar() {
        for label in [MAIN_WINDOW, "w1"] {
            let config = window_config(&main_window(), label);
            assert_eq!(config.decorations, cfg!(target_os = "macos"), "{label}");
        }
    }

    #[test]
    fn saved_state_cannot_bring_the_native_title_bar_back() {
        let flags = restored_state();
        assert!(!flags.contains(StateFlags::DECORATIONS));
        assert!(!flags.contains(StateFlags::VISIBLE));
        assert!(flags.contains(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED));
    }
}
