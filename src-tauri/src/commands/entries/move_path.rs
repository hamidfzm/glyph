//! Moving an entry into another folder, rewriting the links the move would break.

use std::path::{Path, PathBuf};
use tauri::State;

use super::{ensure_dir_within_root, ensure_entry_inside_root, refuse_git_name, unique_path};
use crate::grants::GrantRegistry;
use crate::vault::{relocate, Relink, VaultStore};

/// `folder`, resolved and let through, spelled under `root`. That spelling is
/// another path, so it is let through only when it leads to the same folder.
fn spelled_under_root(
    grants: &GrantRegistry,
    folder: &Path,
    root: &str,
    root_dir: &Path,
) -> Result<PathBuf, String> {
    let relative = folder.strip_prefix(root_dir).unwrap_or(folder);
    let spelled = Path::new(root).join(relative);
    if ensure_dir_within_root(grants, &spelled, root_dir)? != folder {
        return Err("Refusing to write to a folder other than the one named".to_string());
    }
    Ok(spelled)
}

/// Move a note or folder into `to_dir` (same name, collision-safe), rewriting
/// the links the move would break. Both the source's parent and the destination
/// must be inside `root`, and a folder can't be moved into itself or a
/// descendant. The entry is planned and moved to the folder `to_dir` resolves
/// to, spelled under `root` as the index spells it. A move into the current
/// directory is a no-op that reports the original path; a dry run reports
/// without moving or writing.
#[tauri::command]
pub async fn move_path(
    from: String,
    to_dir: String,
    root: String,
    dry_run: bool,
    grants: State<'_, GrantRegistry>,
    store: State<'_, VaultStore>,
) -> Result<Relink, String> {
    let root_dir = grants.ensure_workspace(&root)?;
    let source = Path::new(&from);
    let source_abs = ensure_entry_inside_root(&grants, source, &root_dir)?;
    let dest_abs = ensure_dir_within_root(&grants, Path::new(&to_dir), &root_dir)?;
    let parent = source
        .parent()
        .ok_or_else(|| "Path has no parent directory".to_string())?;

    if dest_abs == source_abs || dest_abs.starts_with(&source_abs) {
        return Err("Can't move an item into itself".to_string());
    }
    // Moving into the current parent is a no-op.
    if parent.canonicalize().is_ok_and(|parent| parent == dest_abs) {
        return Ok(Relink::unmoved(from));
    }
    let dest_dir = spelled_under_root(&grants, &dest_abs, &root, &root_dir)?;

    let name = source
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Invalid file name".to_string())?;
    let typed = Path::new(name);
    let target = if let Some(ext) = typed.extension().and_then(|e| e.to_str()) {
        let stem = typed.file_stem().and_then(|s| s.to_str()).unwrap_or(name);
        unique_path(&dest_dir, stem, Some(ext))
    } else {
        unique_path(&dest_dir, name, None)
    };
    refuse_git_name(&target)?;

    relocate(&root, source, &target, dry_run, &grants, &store)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(windows)]
    use crate::commands::entries::test_support::junction;
    use crate::commands::entries::test_support::{app_with_root, listed, move_path};
    use crate::vault::test_support::in_vault;
    use crate::vault::test_support::link_folder;
    use crate::vault::test_support::unique_tmp;
    use std::fs;
    use tauri::async_runtime::block_on;
    use tauri::Manager;

    // A name that lands as `.git` once Win32 trims it. The folder is planted
    // with the prefix that keeps its name, as another program can.
    #[cfg(windows)]
    #[test]
    fn a_move_never_lands_an_entry_on_git() {
        for name in [".git.", ".git ", ".GIT. "] {
            let ws = unique_tmp("move_git");
            let (root, resolved) = (ws.to_string_lossy(), ws.canonicalize().unwrap());
            let dest = ws.join("dest");
            fs::create_dir(&dest).unwrap();
            let folder = resolved.join("src").join(name);
            fs::create_dir_all(folder.join("hooks")).unwrap();

            let moved = move_path(
                folder.to_string_lossy().to_string(),
                dest.to_string_lossy().to_string(),
                root.to_string(),
            );
            assert!(moved.is_err(), "{name:?}: {moved:?}");
            assert!(listed(&dest).is_empty(), "{name:?}");
            assert!(folder.is_dir(), "{name:?}");

            // The app makes no such folder itself.
            let made = resolved.join("made").join(name);
            let app = app_with_root(&root);
            let refused = crate::commands::file::create_dir_all(
                made.to_string_lossy().to_string(),
                app.state::<GrantRegistry>(),
            );
            assert!(refused.is_err(), "{name:?}");
            assert!(!resolved.join("made").exists(), "{name:?}");
            fs::remove_dir_all(&resolved).unwrap();
        }
    }

    #[test]
    fn a_move_never_lands_a_link_on_git() {
        let ws = unique_tmp("move_git_link");
        let (src, dest, real) = (ws.join("src"), ws.join("dest"), ws.join("real"));
        for folder in [&src, &dest, &real] {
            fs::create_dir(folder).unwrap();
        }
        // Where the link leads says nothing about the name it has.
        let link = src.join(".git");
        crate::vault::test_support::link_folder(&real, &link);

        let refused = move_path(
            link.to_string_lossy().to_string(),
            dest.to_string_lossy().to_string(),
            ws.to_string_lossy().to_string(),
        );
        // The move's own check, not only the one `relocate` repeats.
        assert_eq!(refused.unwrap_err(), "Refusing to name an entry .git");
        assert!(listed(&dest).is_empty());
        fs::remove_dir_all(&ws).unwrap();
    }

    // Without its `\\?\` prefix, Windows drops the dot a name ends in and opens
    // the folder it then names.
    #[cfg(windows)]
    #[test]
    fn a_move_never_lands_in_a_folder_other_than_the_one_checked() {
        let outer = unique_tmp("move_dotted");
        let (ws, outside) = (outer.join("ws"), outer.join("outside"));
        fs::create_dir_all(ws.join("Notes")).unwrap();
        fs::create_dir(&outside).unwrap();
        junction(&ws.join("out"), &outside);
        let note = ws.join("note.md");
        fs::write(&note, "x").unwrap();

        let resolved = ws.canonicalize().unwrap();
        for (dotted, undotted) in [("out.", "out"), ("Notes.", "Notes")] {
            let dotted = resolved.join(dotted);
            fs::create_dir(&dotted).unwrap();
            let refused = move_path(
                note.to_string_lossy().to_string(),
                dotted.to_string_lossy().to_string(),
                ws.to_string_lossy().to_string(),
            );
            assert!(refused.is_err(), "{dotted:?}");
            assert!(note.is_file(), "{dotted:?}");
            assert!(listed(&ws.join(undotted)).is_empty(), "{undotted}");
        }
        fs::remove_dir_all(resolved.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_folder_is_respelled_only_where_the_spelling_leads_to_it() {
        let ws = unique_tmp("respelled_folder");
        let root = ws.to_string_lossy().to_string();
        fs::create_dir_all(ws.join("A").join("Notes")).unwrap();
        fs::create_dir(ws.join("Notes")).unwrap();
        let app = app_with_root(&root);
        let grants = app.state::<GrantRegistry>();
        let root_dir = ws.canonicalize().unwrap();
        let notes = root_dir.join("Notes");

        let respelled = |root: &str| spelled_under_root(&grants, &notes, root, &root_dir);
        assert_eq!(respelled(&root), Ok(ws.join("Notes")));
        // Another folder in the workspace, one outside it, and none.
        assert!(respelled(&ws.join("A").to_string_lossy()).is_err());
        let outside = unique_tmp("respelled_outside");
        fs::create_dir(outside.join("Notes")).unwrap();
        assert!(respelled(&outside.to_string_lossy()).is_err());
        assert!(respelled(&ws.join("Missing").to_string_lossy()).is_err());
        fs::remove_dir_all(&outside).unwrap();
        fs::remove_dir_all(&ws).unwrap();
    }

    #[test]
    fn move_into_own_subfolder_is_refused() {
        let root = unique_tmp("move_into_self");
        let folder = root.join("folder");
        let child = folder.join("child");
        fs::create_dir_all(&child).unwrap();

        let app = app_with_root(&root.to_string_lossy());
        let result = block_on(super::move_path(
            folder.to_string_lossy().to_string(),
            child.to_string_lossy().to_string(),
            root.to_string_lossy().to_string(),
            false,
            app.state::<GrantRegistry>(),
            app.state::<VaultStore>(),
        ));
        // The guard must answer, not the OS rename failure.
        assert_eq!(result.unwrap_err(), "Can't move an item into itself");
        assert!(folder.is_dir());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn move_relocates_a_file_into_a_subfolder() {
        let root = unique_tmp("move_file");
        let root_s = root.to_string_lossy().to_string();
        let sub = root.join("sub");
        fs::create_dir(&sub).unwrap();
        fs::write(root.join("note.md"), "body").unwrap();

        let moved = move_path(
            root.join("note.md").to_string_lossy().to_string(),
            sub.to_string_lossy().to_string(),
            root_s.clone(),
        )
        .unwrap();
        assert_eq!(Path::new(&moved), sub.join("note.md"));
        assert!(!root.join("note.md").exists());
        assert_eq!(fs::read_to_string(&moved).unwrap(), "body");
        let _ = fs::remove_dir_all(&root);
    }

    /// A workspace where `Index.md` links `A/flow.md` by its path, and
    /// `Shortcut` leads to the `Notes` folder.
    fn linked_workspace(name: &str) -> PathBuf {
        let root = unique_tmp(name);
        for folder in ["A", "Notes", "Sub", ".hidden"] {
            fs::create_dir(root.join(folder)).unwrap();
        }
        fs::write(root.join("A").join("flow.md"), "[home](../Index.md)").unwrap();
        fs::write(root.join("Index.md"), "[[A/flow]] [f](A/flow.md)").unwrap();
        link_folder(&root.join("Notes"), &root.join("Shortcut"));
        root
    }

    /// Move `A/flow.md` into `to_dir`; the path reported, and the links after.
    fn move_flow(root: &Path, to_dir: &Path) -> (PathBuf, String) {
        let app = app_with_root(&root.to_string_lossy());
        let run = |dry_run| {
            block_on(super::move_path(
                root.join("A").join("flow.md").to_string_lossy().to_string(),
                to_dir.to_string_lossy().to_string(),
                root.to_string_lossy().to_string(),
                dry_run,
                app.state::<GrantRegistry>(),
                app.state::<VaultStore>(),
            ))
            .unwrap()
            .new_path
        };
        let preview = run(true);
        let moved = run(false);
        assert_eq!(preview, moved);
        let links = fs::read_to_string(root.join("Index.md")).unwrap();
        (PathBuf::from(moved), links)
    }

    #[test]
    fn a_move_is_planned_at_the_path_the_entry_lands_on() {
        let spellings = [
            ("Notes", "Notes/flow"),
            ("Sub/../Notes", "Notes/flow"),
            ("Notes/.", "Notes/flow"),
            ("Shortcut", "Notes/flow"),
            ("Sub/../Shortcut", "Notes/flow"),
            ("Sub/..", "flow"),
            #[cfg(any(windows, target_os = "macos"))]
            ("notes", "Notes/flow"),
            #[cfg(any(windows, target_os = "macos"))]
            ("SHORTCUT", "Notes/flow"),
        ];
        for (spelled, landed) in spellings {
            let root = linked_workspace("move_spelled");
            let (moved, links) = move_flow(&root, &root.join(spelled));
            assert_eq!(
                moved.to_string_lossy(),
                in_vault(&root, &format!("{landed}.md")),
                "{spelled}"
            );
            assert_eq!(links, format!("[[{landed}]] [f]({landed}.md)"), "{spelled}");
            assert!(moved.is_file(), "{spelled}");
            fs::remove_dir_all(&root).unwrap();
        }
    }

    #[test]
    fn a_move_through_a_link_to_a_hidden_folder_is_planned_out_of_the_index() {
        let root = linked_workspace("move_hidden");
        link_folder(&root.join(".hidden"), &root.join("Shown"));
        let (moved, links) = move_flow(&root, &root.join("Shown"));
        assert_eq!(moved, root.join(".hidden").join("flow.md"));
        // A markdown link reaches a note the index skips; no wikilink does.
        assert_eq!(links, "[[A/flow]] [f](.hidden/flow.md)");
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_move_never_takes_a_name_held_where_it_lands() {
        for spelled in ["Sub/../Notes", "Shortcut"] {
            let root = linked_workspace("move_taken");
            let held = root.join("Notes").join("flow.md");
            fs::write(&held, "held").unwrap();
            let (moved, _) = move_flow(&root, &root.join(spelled));
            assert_eq!(moved, root.join("Notes").join("flow 1.md"), "{spelled}");
            assert_eq!(fs::read_to_string(&held).unwrap(), "held", "{spelled}");
            fs::remove_dir_all(&root).unwrap();
        }
    }

    #[test]
    fn a_move_keeps_the_spelling_of_a_workspace_opened_through_a_link() {
        for resolved in [false, true] {
            let outer = unique_tmp("move_linked_root");
            let real = linked_workspace("move_real_root");
            let root = outer.join("workspace");
            link_folder(&real, &root);
            // The folder as the tree spells it, or as a picker might.
            let to_dir = if resolved { &real } else { &root }.join("Notes");
            let (moved, links) = move_flow(&root, &to_dir);
            assert_eq!(moved, root.join("Notes").join("flow.md"));
            assert_eq!(links, "[[Notes/flow]] [f](Notes/flow.md)");
            fs::remove_dir_all(&outer).unwrap();
            fs::remove_dir_all(&real).unwrap();
        }
    }

    #[test]
    fn move_dedupes_on_collision() {
        let root = unique_tmp("move_dupe");
        let root_s = root.to_string_lossy().to_string();
        let sub = root.join("sub");
        fs::create_dir(&sub).unwrap();
        fs::write(sub.join("note.md"), "existing").unwrap();
        fs::write(root.join("note.md"), "moved").unwrap();

        let moved = move_path(
            root.join("note.md").to_string_lossy().to_string(),
            sub.to_string_lossy().to_string(),
            root_s.clone(),
        )
        .unwrap();
        assert!(moved.ends_with("note 1.md"));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn move_into_same_dir_is_a_noop() {
        let root = unique_tmp("move_noop");
        let root_s = root.to_string_lossy().to_string();
        fs::write(root.join("note.md"), "x").unwrap();
        let from = root.join("note.md").to_string_lossy().to_string();
        let moved = move_path(from.clone(), root_s.clone(), root_s.clone()).unwrap();
        assert_eq!(moved, from);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn move_folder_into_itself_is_refused() {
        let root = unique_tmp("move_self");
        let root_s = root.to_string_lossy().to_string();
        let folder = root.join("Docs");
        fs::create_dir(&folder).unwrap();
        let result = move_path(
            folder.to_string_lossy().to_string(),
            folder.to_string_lossy().to_string(),
            root_s.clone(),
        );
        assert!(result.is_err());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn move_outside_root_is_refused() {
        let root = unique_tmp("move_guard_root");
        let outside = unique_tmp("move_guard_outside");
        fs::write(root.join("note.md"), "x").unwrap();
        let result = move_path(
            root.join("note.md").to_string_lossy().to_string(),
            outside.to_string_lossy().to_string(),
            root.to_string_lossy().to_string(),
        );
        assert!(result.is_err());
        assert!(root.join("note.md").exists());
        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn move_relocates_a_folder_without_extension() {
        let root = unique_tmp("move_folder");
        let root_s = root.to_string_lossy().to_string();
        let docs = root.join("Docs");
        fs::create_dir(&docs).unwrap();
        fs::write(docs.join("a.md"), "x").unwrap();
        let sub = root.join("sub");
        fs::create_dir(&sub).unwrap();
        let moved = move_path(
            docs.to_string_lossy().to_string(),
            sub.to_string_lossy().to_string(),
            root_s.clone(),
        )
        .unwrap();
        assert_eq!(Path::new(&moved), sub.join("Docs"));
        assert!(sub.join("Docs").join("a.md").is_file());
        assert!(!docs.exists());
        let _ = fs::remove_dir_all(&root);
    }
}
