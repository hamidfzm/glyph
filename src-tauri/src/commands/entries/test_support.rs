//! Fixtures the entry command tests share: a mock app with a granted root,
//! and each command called with the defaults its tests leave alone.

use super::*;
use crate::vault::VaultStore;
use std::fs;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::async_runtime::block_on;
use tauri::test::{mock_app, MockRuntime};
use tauri::Manager;

pub(super) fn app_with_root(root: &str) -> tauri::App<MockRuntime> {
    let app = mock_app();
    app.manage(GrantRegistry::default());
    app.manage(VaultStore::default());
    app.state::<GrantRegistry>()
        .grant_workspace(Path::new(root))
        .unwrap();
    app
}

// Local wrappers shadow the real commands (local items win over the
// `use super::*` glob) so the pre-grant test bodies stay unchanged.
pub(super) fn create_note(dir: String, root: String) -> Result<String, String> {
    let app = app_with_root(&root);
    super::create::create_note(dir, root, app.state::<GrantRegistry>())
}

pub(super) fn create_canvas(dir: String, root: String) -> Result<String, String> {
    let app = app_with_root(&root);
    super::create::create_canvas(dir, root, app.state::<GrantRegistry>())
}

pub(super) fn create_folder(dir: String, root: String) -> Result<String, String> {
    let app = app_with_root(&root);
    super::create::create_folder(dir, root, app.state::<GrantRegistry>())
}

pub(super) fn rename_path(path: String, new_name: String, root: String) -> Result<String, String> {
    rename_with_types(&path, &new_name, &root, &[])
}

/// A rename from a window whose plugins registered `extensions`.
pub(super) fn rename_with_types(
    path: &str,
    new_name: &str,
    root: &str,
    extensions: &[&str],
) -> Result<String, String> {
    let app = app_with_root(root);
    let (grants, store) = (app.state::<GrantRegistry>(), app.state::<VaultStore>());
    block_on(super::rename_path::rename_path(
        path.to_string(),
        new_name.to_string(),
        root.to_string(),
        false,
        extensions.iter().map(|ext| ext.to_string()).collect(),
        grants,
        store,
    ))
    .map(|done| done.new_path)
}

pub(super) fn duplicate_path(path: String, root: String) -> Result<String, String> {
    let app = app_with_root(&root);
    super::duplicate_path::duplicate_path(path, root, app.state::<GrantRegistry>())
}

pub(super) fn move_path(from: String, to_dir: String, root: String) -> Result<String, String> {
    let app = app_with_root(&root);
    let (grants, store) = (app.state::<GrantRegistry>(), app.state::<VaultStore>());
    block_on(super::move_path::move_path(
        from, to_dir, root, false, grants, store,
    ))
    .map(|done| done.new_path)
}

// Erases rather than trashing, so the tests never put a fixture in the real
// Trash. The trash step itself is driven through `delete_entry` with a stand-in.
pub(super) fn delete_path(path: String, root: String) -> Result<(), String> {
    let app = app_with_root(&root);
    block_on(super::delete_path::delete_path(
        path,
        root,
        Some(true),
        app.state::<GrantRegistry>(),
    ))
    .map(|_| ())
}

#[cfg(windows)]
pub(super) fn junction(link: &Path, target: &Path) {
    // Junctions are the Windows escape vector symlinks are on unix, and
    // unlike symlinks they need no privilege to create.
    let output = std::process::Command::new("cmd")
        .arg("/C")
        .arg("mklink")
        .arg("/J")
        .arg(link)
        .arg(target)
        .output()
        .expect("cmd should run");
    assert!(output.status.success(), "mklink /J failed");
}

pub(super) fn unique_tmp(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "glyph_create_{}_{}_{}",
        name,
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&dir).unwrap();
    dir
}

/// The names `dir` lists, as the disk spells them.
pub(super) fn listed(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().to_string())
        .collect();
    names.sort();
    names
}
