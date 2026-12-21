//! The shared fixture vault. `src-tauri/fixtures/vault/` is a real workspace
//! checked into the repo and copied into a temp directory per test, so a test
//! may create, edit and delete inside it. `fixtures/vault-frontmatter.json`
//! carries the frontmatter expectations that `src/lib/frontmatter.test.ts`
//! asserts too, which is what keeps the two parsers in step. The temp-folder
//! and link helpers here serve the tests of the whole crate.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::test::{mock_app, MockRuntime};
use tauri::Manager;

use crate::grants::GrantRegistry;
use crate::vault::VaultStore;

pub(crate) fn fixtures_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures")
}

/// An empty temp directory, unique per call: the counter keeps calls apart
/// within a run, and the process id and time keep runs apart.
pub(crate) fn unique_tmp(name: &str) -> PathBuf {
    static CALLS: AtomicU64 = AtomicU64::new(0);
    let dir = std::env::temp_dir().join(format!(
        "glyph_test_{}_{}_{}_{}",
        name,
        std::process::id(),
        CALLS.fetch_add(1, Ordering::Relaxed),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&dir).unwrap();
    dir
}

/// A writable copy of the fixture vault.
pub(crate) fn fixture_vault(name: &str) -> PathBuf {
    let dir = unique_tmp(name);
    copy_tree(&fixtures_dir().join("vault"), &dir);
    dir
}

fn copy_tree(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap().flatten() {
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy_tree(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), target).unwrap();
        }
    }
}

/// A mock app carrying a grant for `dir` plus an empty vault store, so the
/// command surface runs without a real window manager.
pub(crate) fn app_with_workspace(dir: &Path) -> tauri::App<MockRuntime> {
    let app = mock_app();
    app.manage(GrantRegistry::default());
    app.manage(VaultStore::default());
    app.state::<GrantRegistry>().grant_workspace(dir).unwrap();
    app
}

/// A mock app with no grant at all, for the denial tests.
pub(crate) fn app_without_grants() -> tauri::App<MockRuntime> {
    let app = mock_app();
    app.manage(GrantRegistry::default());
    app.manage(VaultStore::default());
    app
}

/// Point `link` at the folder `target`: a symlink on unix, a junction on
/// Windows, which needs no privilege to create.
pub(crate) fn link_folder(target: &Path, link: &Path) {
    #[cfg(unix)]
    std::os::unix::fs::symlink(target, link).unwrap();
    #[cfg(windows)]
    {
        // `.output()` captures the console chatter `.status()` would leak
        // past libtest's capture.
        let made = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(link)
            .arg(target)
            .output()
            .unwrap();
        assert!(made.status.success(), "mklink /J failed");
    }
}

/// `path` relative to `root`, forward-slashed, to compare across platforms.
pub(crate) fn relative(root: &Path, path: &str) -> String {
    path.strip_prefix(&root.to_string_lossy().to_string())
        .unwrap_or(path)
        .trim_start_matches(['/', '\\'])
        .replace('\\', "/")
}

/// Fixture paths as the index spells them, relative to `root`.
pub(crate) fn in_vault(root: &Path, relative: &str) -> String {
    relative
        .split('/')
        .fold(root.to_path_buf(), |path, segment| path.join(segment))
        .to_string_lossy()
        .to_string()
}
