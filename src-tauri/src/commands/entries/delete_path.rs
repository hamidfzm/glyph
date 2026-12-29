//! Deleting an entry: to the system Trash, or erased when asked.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::State;

use super::ensure_entry_inside_root;
use crate::grants::GrantRegistry;

/// What `delete_path` did with the entry.
#[derive(Debug, Serialize)]
#[serde(tag = "outcome", rename_all = "camelCase")]
pub enum Deleted {
    /// The entry left the workspace: it is in the system Trash, or erased when
    /// `permanent` was set.
    Gone,
    /// The Trash would not take the entry (a network drive, a sandbox with no
    /// Trash folder), so nothing changed. Erasing it is the user's call, made
    /// by asking again with `permanent`.
    TrashRefused { reason: String },
}

/// Delete a note or folder by moving it to the system Trash (the Recycle Bin on
/// Windows), so a mistaken delete can be undone from there. `permanent` erases
/// it instead, folders recursively; mobile has no Trash and always erases. The
/// frontend always confirms first. Validated to stay inside `root`.
#[tauri::command]
pub async fn delete_path(
    path: String,
    root: String,
    permanent: Option<bool>,
    grants: State<'_, GrantRegistry>,
) -> Result<Deleted, String> {
    let root = grants.ensure_workspace(&root)?;
    let target = PathBuf::from(path);
    ensure_entry_inside_root(&grants, &target, &root)?;
    // The Trash call blocks (on Windows it runs a shell file operation), so it
    // stays off the runtime's own threads.
    let permanent = permanent.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || delete_entry(&target, permanent, move_to_trash))
        .await
        .map_err(|e| format!("Failed to delete: {e}"))?
}

fn delete_entry(
    target: &Path,
    permanent: bool,
    to_trash: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<Deleted, String> {
    if permanent {
        erase(target)?;
    } else if let Err(reason) = to_trash(target) {
        return Ok(Deleted::TrashRefused { reason });
    }
    Ok(Deleted::Gone)
}

fn erase(target: &Path) -> Result<(), String> {
    if target.is_dir() {
        fs::remove_dir_all(target).map_err(|e| format!("Failed to delete folder: {e}"))
    } else {
        fs::remove_file(target).map_err(|e| format!("Failed to delete: {e}"))
    }
}

// One function for every platform, not one each: mutation testing runs on Linux and
// Windows, so the mutants of a version neither compiles would always survive.
fn move_to_trash(target: &Path) -> Result<(), String> {
    #[cfg(mobile)]
    {
        erase(target)
    }
    // The crate's default on macOS scripts Finder, which needs the user's leave to
    // control it (Apple Events); the file manager call needs none.
    #[cfg(target_os = "macos")]
    {
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        let mut trash = trash::TrashContext::new();
        trash.set_delete_method(DeleteMethod::NsFileManager);
        trash.delete(target).map_err(|e| e.to_string())
    }
    #[cfg(all(desktop, not(target_os = "macos")))]
    {
        trash::delete(target).map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::entries::test_support::{
        app_with_root, create_folder, create_note, delete_path,
    };
    use crate::vault::test_support::unique_tmp;
    use tauri::async_runtime::block_on;
    use tauri::Manager;

    #[test]
    fn delete_path_refuses_the_workspace_parent_named_via_dot_dot() {
        let outer = unique_tmp("delete_parent");
        let ws = outer.join("ws");
        fs::create_dir_all(&ws).unwrap();
        fs::write(outer.join("sibling.txt"), "keep").unwrap();
        let root = ws.to_string_lossy().to_string();
        // `<ws>/..` has parent `<ws>`, so a parent-only check would let
        // remove_dir_all run on the directory that contains the workspace.
        let evil = ws.join("..").to_string_lossy().to_string();

        let err = delete_path(evil, root.clone()).unwrap_err();

        assert!(err.contains("outside the workspace"));
        assert!(outer.join("sibling.txt").exists());
        // The root itself is not a deletable entry either.
        assert!(delete_path(root.clone(), root).is_err());
        assert!(ws.exists());
        let _ = fs::remove_dir_all(&outer);
    }

    #[test]
    fn delete_removes_a_file() {
        let dir = unique_tmp("delete_file");
        let root = dir.to_string_lossy().to_string();
        let note = create_note(root.clone(), root.clone()).unwrap();
        assert!(Path::new(&note).is_file());
        delete_path(note.clone(), root.clone()).unwrap();
        assert!(!Path::new(&note).exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn delete_removes_a_folder_recursively() {
        let root = unique_tmp("delete_folder");
        let root_s = root.to_string_lossy().to_string();
        let folder = create_folder(root_s.clone(), root_s.clone()).unwrap();
        fs::write(Path::new(&folder).join("inner.md"), "x").unwrap();
        delete_path(folder.clone(), root_s.clone()).unwrap();
        assert!(!Path::new(&folder).exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn delete_outside_root_is_refused() {
        let root = unique_tmp("delete_guard_root");
        let outside = unique_tmp("delete_guard_outside");
        let victim = outside.join("victim.md");
        fs::write(&victim, "x").unwrap();
        let result = delete_path(
            victim.to_string_lossy().to_string(),
            root.to_string_lossy().to_string(),
        );
        assert!(result.is_err());
        assert!(victim.exists(), "guarded file must survive");
        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&outside);
    }

    // The default call (no `permanent`) is the one that reaches the Trash, so
    // it must be refused by the grant check before anything is moved.
    #[test]
    fn trashing_outside_root_is_refused_before_the_trash_is_asked() {
        let root = unique_tmp("trash_guard_root");
        let outside = unique_tmp("trash_guard_outside");
        let victim = outside.join("victim.md");
        fs::write(&victim, "x").unwrap();
        let root_s = root.to_string_lossy().to_string();
        let app = app_with_root(&root_s);

        let result = block_on(super::delete_path(
            victim.to_string_lossy().to_string(),
            root_s,
            None,
            app.state::<GrantRegistry>(),
        ));

        assert!(result.is_err());
        assert!(victim.exists(), "guarded file must survive");
        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn delete_hands_the_entry_to_the_trash() {
        let dir = unique_tmp("delete_to_trash");
        let note = dir.join("note.md");
        fs::write(&note, "x").unwrap();
        let mut asked = None;

        let outcome = delete_entry(&note, false, |target| {
            asked = Some(target.to_path_buf());
            fs::remove_file(target).map_err(|e| e.to_string())
        });

        assert!(matches!(outcome, Ok(Deleted::Gone)));
        assert_eq!(asked.as_deref(), Some(note.as_path()));
        assert!(!note.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn delete_keeps_the_entry_when_the_trash_refuses_it() {
        let dir = unique_tmp("delete_trash_refused");
        let folder = dir.join("Folder");
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join("inner.md"), "x").unwrap();

        let outcome = delete_entry(
            &folder,
            false,
            |_| Err("no Trash on this drive".to_string()),
        );

        assert!(matches!(
            outcome,
            Ok(Deleted::TrashRefused { reason }) if reason == "no Trash on this drive"
        ));
        assert!(
            folder.join("inner.md").is_file(),
            "nothing is erased unasked"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn permanent_delete_erases_without_asking_the_trash() {
        let dir = unique_tmp("delete_permanent");
        let folder = dir.join("Folder");
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join("inner.md"), "x").unwrap();
        let note = dir.join("note.md");
        fs::write(&note, "x").unwrap();
        let never = |_: &Path| -> Result<(), String> { panic!("the Trash was asked") };

        assert!(matches!(
            delete_entry(&folder, true, never),
            Ok(Deleted::Gone)
        ));
        assert!(matches!(
            delete_entry(&note, true, never),
            Ok(Deleted::Gone)
        ));

        assert!(!folder.exists() && !note.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn permanent_delete_of_a_missing_entry_reports_the_failure() {
        let dir = unique_tmp("delete_missing");

        let outcome = delete_entry(&dir.join("gone.md"), true, |_| Ok(()));

        assert!(outcome.unwrap_err().starts_with("Failed to delete"));
        let _ = fs::remove_dir_all(&dir);
    }

    // The real Trash, never reached: the crate refuses a path whose folder is missing.
    #[test]
    fn the_trash_refuses_an_entry_it_cannot_find() {
        let dir = unique_tmp("trash_missing");

        let outcome = delete_entry(&dir.join("gone").join("note.md"), false, move_to_trash);

        assert!(matches!(
            outcome,
            Ok(Deleted::TrashRefused { reason }) if !reason.is_empty()
        ));
        let _ = fs::remove_dir_all(&dir);
    }
}
