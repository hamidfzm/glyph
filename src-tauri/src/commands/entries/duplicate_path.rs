//! Copying an entry next to itself.

use std::fs;
use std::path::Path;
use tauri::State;

use super::{ensure_entry_inside_root, unique_path};
use crate::grants::{self, GrantRegistry};

fn copy_dir_recursive(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let dest = to.join(entry.file_name());
        let kind = entry.file_type()?;
        // A symlink could point anywhere; refuse rather than copy its target
        // into the workspace (and rather than skip it silently, INV-7).
        if kind.is_symlink() {
            return Err(std::io::Error::other(format!(
                "{} is a symlink",
                entry.file_name().to_string_lossy()
            )));
        }
        // Opened by its path, as another entry, and copied onto another name.
        grants::refuse_rewritten(Path::new(&entry.file_name()), &entry.path())
            .map_err(std::io::Error::other)?;
        if kind.is_dir() {
            copy_dir_recursive(&entry.path(), &dest)?;
        } else {
            fs::copy(entry.path(), &dest)?;
        }
    }
    Ok(())
}

/// Duplicate a note or folder next to itself: `Note.md` → `Note copy.md`
/// (`Note copy 1.md` on collision), `Folder` → `Folder copy`. Returns the new
/// path. Folders are copied recursively. Validated to stay inside `root`.
#[tauri::command]
pub fn duplicate_path(
    path: String,
    root: String,
    grants: State<'_, GrantRegistry>,
) -> Result<String, String> {
    let root = grants.ensure_workspace(&root)?;
    let source = Path::new(&path);
    ensure_entry_inside_root(&grants, source, &root)?;
    let parent = source
        .parent()
        .ok_or_else(|| "Path has no parent directory".to_string())?;

    let ext = source.extension().and_then(|e| e.to_str());
    let stem = if ext.is_some() {
        source.file_stem().and_then(|s| s.to_str())
    } else {
        source.file_name().and_then(|s| s.to_str())
    }
    .ok_or_else(|| "Invalid file name".to_string())?;

    let dest = unique_path(parent, &format!("{stem} copy"), ext);
    if source.is_dir() {
        if let Err(e) = copy_dir_recursive(source, &dest) {
            let _ = fs::remove_dir_all(&dest);
            return Err(format!("Failed to duplicate folder: {e}"));
        }
    } else {
        fs::copy(source, &dest).map_err(|e| format!("Failed to duplicate: {e}"))?;
    }
    Ok(dest.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(windows)]
    use crate::commands::entries::test_support::listed;
    use crate::commands::entries::test_support::{
        create_folder, create_note, duplicate_path, rename_path,
    };
    use crate::vault::test_support::unique_tmp;

    #[cfg(unix)]
    #[test]
    fn duplicate_path_refuses_a_folder_containing_a_symlink() {
        let outer = unique_tmp("dup_folder_symlink");
        let ws = outer.join("ws");
        let docs = ws.join("Docs");
        fs::create_dir_all(&docs).unwrap();
        fs::write(outer.join("secret.txt"), "s").unwrap();
        fs::write(docs.join("a.md"), "a").unwrap();
        std::os::unix::fs::symlink(outer.join("secret.txt"), docs.join("link.md")).unwrap();
        let root = ws.to_string_lossy().to_string();

        let err = duplicate_path(docs.to_string_lossy().to_string(), root).unwrap_err();

        assert!(err.contains("symlink"), "{err}");
        // No half-copied folder is left behind.
        assert!(!ws.join("Docs copy").exists());
        let _ = fs::remove_dir_all(&outer);
    }

    #[cfg(windows)]
    #[test]
    fn duplicate_path_refuses_a_folder_holding_a_name_win32_rewrites() {
        let ws = unique_tmp("dup_rewritten");
        let resolved = ws.canonicalize().unwrap();
        let (docs, held) = (ws.join("Docs"), resolved.join("Docs"));
        for (name, is_dir) in [(".git ", true), ("x.md.", false)] {
            fs::create_dir(&docs).unwrap();
            fs::write(docs.join("x.md"), "x").unwrap();
            if is_dir {
                fs::create_dir(held.join(name)).unwrap();
            } else {
                fs::write(held.join(name), "another").unwrap();
            }
            let copied = duplicate_path(
                docs.to_string_lossy().to_string(),
                ws.to_string_lossy().to_string(),
            );
            let err = copied.unwrap_err();
            assert!(err.contains("a dot or a space"), "{err}");
            assert_eq!(listed(&ws), ["Docs"]);
            fs::remove_dir_all(&held).unwrap();
        }
        fs::remove_dir_all(&ws).unwrap();
    }

    #[test]
    fn duplicate_file_appends_copy() {
        let dir = unique_tmp("dupe_file");
        let root = dir.to_string_lossy().to_string();
        let note = create_note(root.clone(), root.clone()).unwrap();
        let renamed = rename_path(note, "Note".to_string(), root.clone()).unwrap();
        let copy = duplicate_path(renamed, root.clone()).unwrap();
        assert!(copy.ends_with("Note copy.md"));
        assert!(Path::new(&copy).is_file());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn duplicate_dedupes_copies() {
        let dir = unique_tmp("dupe_dupe");
        let root = dir.to_string_lossy().to_string();
        fs::write(dir.join("Note.md"), "body").unwrap();
        let first = duplicate_path(
            dir.join("Note.md").to_string_lossy().to_string(),
            root.clone(),
        )
        .unwrap();
        let second = duplicate_path(
            dir.join("Note.md").to_string_lossy().to_string(),
            root.clone(),
        )
        .unwrap();
        assert!(first.ends_with("Note copy.md"));
        assert!(second.ends_with("Note copy 1.md"));
        assert_eq!(fs::read_to_string(&first).unwrap(), "body");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn duplicate_folder_copies_recursively() {
        let root = unique_tmp("dupe_folder");
        let root_s = root.to_string_lossy().to_string();
        let folder = create_folder(root_s.clone(), root_s.clone()).unwrap();
        let folder = rename_path(folder, "Docs".to_string(), root_s.clone()).unwrap();
        fs::write(Path::new(&folder).join("a.md"), "x").unwrap();
        let copy = duplicate_path(folder, root_s.clone()).unwrap();
        assert!(copy.ends_with("Docs copy"));
        assert!(Path::new(&copy).join("a.md").is_file());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn duplicate_outside_root_is_refused() {
        let root = unique_tmp("dupe_guard_root");
        let outside = unique_tmp("dupe_guard_outside");
        let victim = outside.join("v.md");
        fs::write(&victim, "x").unwrap();
        let result = duplicate_path(
            victim.to_string_lossy().to_string(),
            root.to_string_lossy().to_string(),
        );
        assert!(result.is_err());
        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn duplicate_folder_copies_nested_subdirs() {
        let root = unique_tmp("dupe_nested");
        let root_s = root.to_string_lossy().to_string();
        let docs = root.join("Docs");
        fs::create_dir(&docs).unwrap();
        let nested = docs.join("nested");
        fs::create_dir(&nested).unwrap();
        fs::write(nested.join("deep.md"), "deep").unwrap();
        let copy = duplicate_path(docs.to_string_lossy().to_string(), root_s.clone()).unwrap();
        assert!(copy.ends_with("Docs copy"));
        assert!(Path::new(&copy).join("nested").join("deep.md").is_file());
        let _ = fs::remove_dir_all(&root);
    }
}
