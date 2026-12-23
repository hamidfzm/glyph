//! New notes, canvases, and folders, under the first default name nothing holds.

use std::fs;
use std::path::Path;
use tauri::State;

use super::{ensure_dir_within_root, unique_path};
use crate::grants::GrantRegistry;

const DEFAULT_NOTE_STEM: &str = "Untitled";
const DEFAULT_FOLDER_NAME: &str = "Untitled Folder";
/// A blank but spec-valid JSON Canvas, so the new file opens as an empty board
/// rather than tripping the parser.
const EMPTY_CANVAS: &str = "{\n\t\"nodes\": [],\n\t\"edges\": []\n}\n";

#[tauri::command]
pub fn create_note(
    dir: String,
    root: String,
    grants: State<'_, GrantRegistry>,
) -> Result<String, String> {
    let root = grants.ensure_workspace(&root)?;
    let dir = Path::new(&dir);
    ensure_dir_within_root(&grants, dir, &root)?;
    let path = unique_path(dir, DEFAULT_NOTE_STEM, Some("md"));
    fs::write(&path, "").map_err(|e| format!("Failed to create note: {e}"))?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn create_canvas(
    dir: String,
    root: String,
    grants: State<'_, GrantRegistry>,
) -> Result<String, String> {
    let root = grants.ensure_workspace(&root)?;
    let dir = Path::new(&dir);
    ensure_dir_within_root(&grants, dir, &root)?;
    let path = unique_path(dir, DEFAULT_NOTE_STEM, Some("canvas"));
    fs::write(&path, EMPTY_CANVAS).map_err(|e| format!("Failed to create canvas: {e}"))?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn create_folder(
    dir: String,
    root: String,
    grants: State<'_, GrantRegistry>,
) -> Result<String, String> {
    let root = grants.ensure_workspace(&root)?;
    let dir = Path::new(&dir);
    ensure_dir_within_root(&grants, dir, &root)?;
    let path = unique_path(dir, DEFAULT_FOLDER_NAME, None);
    fs::create_dir(&path).map_err(|e| format!("Failed to create folder: {e}"))?;
    Ok(path.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::entries::test_support::{create_canvas, create_folder, create_note};
    use crate::vault::test_support::unique_tmp;
    use tauri::test::mock_app;
    use tauri::Manager;

    #[test]
    fn create_note_makes_untitled_md() {
        let dir = unique_tmp("note");
        let root = dir.to_string_lossy().to_string();
        let path = create_note(root.clone(), root.clone()).unwrap();
        assert!(path.ends_with("Untitled.md"));
        assert!(Path::new(&path).is_file());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn create_canvas_makes_untitled_canvas_with_blank_board() {
        let dir = unique_tmp("canvas");
        let root = dir.to_string_lossy().to_string();
        let path = create_canvas(root.clone(), root.clone()).unwrap();
        assert!(path.ends_with("Untitled.canvas"));
        let contents = fs::read_to_string(&path).unwrap();
        assert!(contents.contains("\"nodes\""));
        assert!(contents.contains("\"edges\""));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn create_note_dedupes_on_collision() {
        let dir = unique_tmp("note_dupe");
        let root = dir.to_string_lossy().to_string();
        let first = create_note(root.clone(), root.clone()).unwrap();
        let second = create_note(root.clone(), root.clone()).unwrap();
        assert!(first.ends_with("Untitled.md"));
        assert!(second.ends_with("Untitled 1.md"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn create_folder_makes_untitled_folder() {
        let dir = unique_tmp("folder");
        let root = dir.to_string_lossy().to_string();
        let path = create_folder(root.clone(), root.clone()).unwrap();
        assert!(path.ends_with("Untitled Folder"));
        assert!(Path::new(&path).is_dir());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn create_in_subdir_within_root_is_allowed() {
        let root = unique_tmp("sub_root");
        let sub = root.join("notes");
        fs::create_dir(&sub).unwrap();
        let path = create_note(
            sub.to_string_lossy().to_string(),
            root.to_string_lossy().to_string(),
        )
        .unwrap();
        assert!(Path::new(&path).starts_with(&sub));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn ungranted_root_is_refused_even_when_dir_equals_root() {
        let dir = unique_tmp("ungranted_root");
        let root = dir.to_string_lossy().to_string();
        let app = mock_app();
        app.manage(GrantRegistry::default());
        let result = super::create_note(root.clone(), root.clone(), app.state::<GrantRegistry>());
        let err = result.expect_err("must be denied");
        assert!(err.starts_with("path is outside the allowed workspaces and files:"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn create_outside_root_is_refused() {
        let root = unique_tmp("guard_root");
        let outside = unique_tmp("guard_outside");
        let result = create_note(
            outside.to_string_lossy().to_string(),
            root.to_string_lossy().to_string(),
        );
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("outside the workspace"));
        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&outside);
    }
}
