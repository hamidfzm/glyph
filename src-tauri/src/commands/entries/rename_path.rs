//! Renaming an entry in its folder, rewriting the links the rename would break.

use std::ffi::OsStr;
use std::path::Path;
use tauri::State;

use super::{ensure_entry_inside_root, refuse_git_name, unique_path, UNSAFE_NAME_CHARS};
use crate::extensions::{checked_extensions, has_extension};
use crate::grants::{GrantRegistry, TRIMMED_BY_WIN32};
use crate::vault::{relocate, respelled, Relink, VaultStore};

/// Reduce a user-typed name to a single safe path component: drops the
/// characters a name may not hold, trims whitespace.
fn sanitize_name(name: &str) -> String {
    name.chars()
        .filter(|c| !UNSAFE_NAME_CHARS.contains(c))
        .collect::<String>()
        .trim()
        .to_string()
}

/// The stem and extension `source` takes for a `typed` name; an empty stem
/// means no name is left. A file keeps its extension unless the name ends in
/// that extension or in another of its kind, a document's for a document and
/// an image's for an image: any other dot belongs to the name ("Trip v1.2").
/// A file whose extension is in `plugin_extensions` counts as a document.
/// A folder has no extension.
fn renamed_parts<'a>(
    source: &'a Path,
    typed: &'a str,
    plugin_extensions: &[&str],
) -> (&'a str, Option<&'a str>) {
    // Windows drops a trailing dot or space, so a name must not end in one.
    let bare = typed.trim_end_matches(TRIMMED_BY_WIN32);
    if bare.is_empty() || !source.is_file() {
        return (bare, None);
    }
    let bare_path = Path::new(bare);
    let typed_ext = bare_path.extension().and_then(|ext| ext.to_str());
    let stem = bare_path.file_stem().and_then(|stem| stem.to_str());
    let as_typed = (stem.unwrap_or(bare), typed_ext);
    let own_ext = source.extension().and_then(|ext| ext.to_str());
    let Some(own_ext) = own_ext.filter(|ext| !ext.is_empty()) else {
        return as_typed;
    };
    let its_own = typed_ext.is_some_and(|ext| ext.eq_ignore_ascii_case(own_ext));
    let is_document =
        |path: &Path| crate::is_supported_file(path) || has_extension(path, plugin_extensions);
    let both_documents = is_document(bare_path) && is_document(source);
    let both_images = crate::is_image_file(bare_path) && crate::is_image_file(source);
    if its_own || both_documents || both_images {
        return as_typed;
    }
    // The extension ends the name here, so a typed trailing dot stays ("5 p.m.").
    (typed, Some(own_ext))
}

/// Whether `name` is what `source` is called already: its whole name, or a
/// file's name without its extension, which is what the rename box offers.
fn is_current_name(source: &Path, name: &str) -> bool {
    let name = Some(OsStr::new(name));
    source.file_name() == name || (source.is_file() && source.file_stem() == name)
}

/// Rename `path` to `new_name` within the same directory, rewriting the links
/// the rename would break. A file keeps its extension (so "My Note" stays a
/// `.md` file) unless the name ends in one `renamed_parts` accepts. Reports
/// the final (collision-safe) path; a dry run reports it without renaming or writing.
/// `extensions` are the window's plugin file types: they only decide where the
/// typed name splits, and the entry stays in its folder whatever they hold.
#[tauri::command]
pub async fn rename_path(
    path: String,
    new_name: String,
    root: String,
    dry_run: bool,
    extensions: Vec<String>,
    grants: State<'_, GrantRegistry>,
    store: State<'_, VaultStore>,
) -> Result<Relink, String> {
    let root_dir = grants.ensure_workspace(&root)?;
    let extensions = checked_extensions(&extensions)?;
    let source = Path::new(&path);
    ensure_entry_inside_root(&grants, source, &root_dir)?;
    let parent = source
        .parent()
        .ok_or_else(|| "Path has no parent directory".to_string())?;

    let sanitized = sanitize_name(&new_name);
    let (stem, ext) = renamed_parts(source, &sanitized, &extensions);
    if stem.is_empty() {
        return Err("Name is empty".to_string());
    }

    // Renaming to the current name (including typing it without its extension) is
    // a no-op; return before unique_path would bump it to "<name> 1".
    let desired = match ext {
        Some(ext) => parent.join(format!("{stem}.{ext}")),
        None => parent.join(stem),
    };
    if desired == source || is_current_name(source, &new_name) {
        return Ok(Relink::unmoved(path));
    }

    // Where the filesystem ignores case, the same name in other letters exists
    // already, as the entry itself: unique_path would bump it to "<name> 1".
    let target = if respelled(source, &desired) {
        desired
    } else {
        unique_path(parent, stem, ext)
    };
    refuse_git_name(&target)?;
    relocate(&root, source, &target, dry_run, &grants, &store)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::entries::test_support::{
        app_with_root, create_folder, create_note, listed, rename_path, rename_with_types,
    };
    use crate::vault::test_support::unique_tmp;
    use std::fs;
    use tauri::async_runtime::block_on;
    use tauri::test::mock_app;
    use tauri::Manager;

    #[test]
    fn rename_never_lands_an_entry_on_git() {
        let ws = unique_tmp("rename_git");
        let sub = ws.join("sub");
        fs::create_dir_all(&sub).unwrap();
        let root = ws.to_string_lossy().to_string();
        let s = |p: &Path| p.to_string_lossy().to_string();

        // A folder built with ordinary writes, then renamed: its hook would run
        // at the user's next commit, and git finds the name in any case.
        for (dir, name) in [(&ws, ".git"), (&ws, ".GIT"), (&sub, ".git"), (&sub, ".Git")] {
            let folder = dir.join("Untitled Folder");
            fs::create_dir_all(folder.join("hooks")).unwrap();
            fs::write(folder.join("hooks").join("pre-commit"), "#!/bin/sh\n").unwrap();
            // The rename's own check, not only the one `relocate` repeats.
            let err = rename_path(s(&folder), name.to_string(), root.clone()).unwrap_err();
            assert_eq!(err, "Refusing to name an entry .git");
            assert!(folder.join("hooks").join("pre-commit").is_file());
            let landed = listed(dir).iter().any(|n| n.eq_ignore_ascii_case(".git"));
            assert!(!landed, "{name} landed in {}", dir.display());
            fs::remove_dir_all(&folder).unwrap();
        }
        // A file named `.git` is a gitfile: it sends git to the folder it names.
        let plain = ws.join("notes");
        fs::write(&plain, "gitdir: ../elsewhere\n").unwrap();
        let err = rename_path(s(&plain), ".git".to_string(), root.clone()).unwrap_err();
        assert_eq!(err, "Refusing to name an entry .git");
        assert!(plain.is_file());
        assert!(!ws.join(".git").exists());
        // A note keeps its extension, so the name it lands on is not git's.
        let note = ws.join("note.md");
        fs::write(&note, "x").unwrap();
        let renamed = rename_path(s(&note), ".git".to_string(), root).unwrap();
        assert_eq!(Path::new(&renamed).file_name().unwrap(), ".git.md");
        let _ = fs::remove_dir_all(&ws);
    }

    #[test]
    fn rename_with_separators_or_dot_dot_stays_inside_root() {
        let root = unique_tmp("rename_guard");
        let canonical_root = root.canonicalize().unwrap();

        // sanitize_name strips separators but keeps dots; whatever survives
        // must land inside the workspace, never above it.
        for (i, evil) in ["../escape", "..\\escape"].iter().enumerate() {
            let file = root.join(format!("victim{i}.md"));
            fs::write(&file, "x").unwrap();
            // Every sanitized name is a valid single component, so the rename
            // must succeed; requiring it keeps the containment assert reachable.
            let new_path = rename_path(
                file.to_string_lossy().to_string(),
                evil.to_string(),
                root.to_string_lossy().to_string(),
            )
            .expect("sanitized rename should succeed");
            let landed = Path::new(&new_path).canonicalize().unwrap();
            assert!(
                landed.starts_with(&canonical_root),
                "rename to {evil:?} escaped the root: {new_path}"
            );
        }
        // Nothing but dots names nothing, a note included.
        let file = root.join("victim.md");
        fs::write(&file, "x").unwrap();
        let nameless = rename_path(
            file.to_string_lossy().to_string(),
            "..".to_string(),
            root.to_string_lossy().to_string(),
        );
        assert_eq!(nameless.unwrap_err(), "Name is empty");
        assert!(file.is_file());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rename_preserves_extension_when_omitted() {
        let dir = unique_tmp("rename_ext");
        let root = dir.to_string_lossy().to_string();
        let note = create_note(root.clone(), root.clone()).unwrap();
        let renamed = rename_path(note, "My Note".to_string(), root.clone()).unwrap();
        assert!(renamed.ends_with("My Note.md"));
        assert!(Path::new(&renamed).is_file());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_dedupes_on_collision() {
        let dir = unique_tmp("rename_dupe");
        let root = dir.to_string_lossy().to_string();
        fs::write(dir.join("Taken.md"), "x").unwrap();
        let note = create_note(root.clone(), root.clone()).unwrap();
        let renamed = rename_path(note, "Taken".to_string(), root.clone()).unwrap();
        assert!(renamed.ends_with("Taken 1.md"));
        // A typed extension stays last: the count goes before it.
        let note = create_note(root.clone(), root.clone()).unwrap();
        let renamed = rename_path(note, "Taken.md".to_string(), root.clone()).unwrap();
        assert!(renamed.ends_with("Taken 2.md"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_strips_illegal_characters() {
        let dir = unique_tmp("rename_illegal");
        let root = dir.to_string_lossy().to_string();
        let note = create_note(root.clone(), root.clone()).unwrap();
        let renamed = rename_path(note, "a/b:c*?".to_string(), root.clone()).unwrap();
        assert!(renamed.ends_with("abc.md"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_empty_name_errors() {
        let dir = unique_tmp("rename_empty");
        let root = dir.to_string_lossy().to_string();
        let note = create_note(root.clone(), root.clone()).unwrap();
        let result = rename_path(note, "   ".to_string(), root.clone());
        assert!(result.is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_keeps_typed_extension() {
        let dir = unique_tmp("rename_typed_ext");
        let root = dir.to_string_lossy().to_string();
        let note = create_note(root.clone(), root.clone()).unwrap();
        let renamed = rename_path(note, "readme.markdown".to_string(), root.clone()).unwrap();
        assert!(renamed.ends_with("readme.markdown"));
        // In any case, and without the stray dot after it.
        let renamed = rename_path(renamed, "README.MD.".to_string(), root.clone()).unwrap();
        assert!(renamed.ends_with("README.MD"));
        assert_eq!(listed(&dir), ["README.MD"]);
        // Another kind of document too, which is how a diagram is started
        // from the tree.
        let renamed = rename_path(renamed, "flow.d2".to_string(), root.clone()).unwrap();
        assert!(renamed.ends_with("flow.d2"));
        assert_eq!(listed(&dir), ["flow.d2"]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_keeps_the_extension_when_the_name_has_a_dot() {
        let dir = unique_tmp("rename_dotted");
        let root = dir.to_string_lossy().to_string();
        // No ending here is another document's: ".2", the "m" of "p.m.", a
        // video, or an image, which a note cannot become.
        let names = [
            "Trip v1.2",
            "Meeting at 5 p.m.",
            "Convert .mov to .mp4",
            "logo.png",
        ];
        for name in names {
            let note = create_note(root.clone(), root.clone()).unwrap();
            let renamed = rename_path(note, name.to_string(), root.clone()).unwrap();
            assert_eq!(Path::new(&renamed), dir.join(format!("{name}.md")));
        }
        // A second note of that name counts before the extension it kept.
        let note = create_note(root.clone(), root.clone()).unwrap();
        let renamed = rename_path(note, "Trip v1.2".to_string(), root.clone()).unwrap();
        assert!(renamed.ends_with("Trip v1.2 1.md"));
        assert_eq!(
            listed(&dir),
            [
                "Convert .mov to .mp4.md",
                "Meeting at 5 p.m..md",
                "Trip v1.2 1.md",
                "Trip v1.2.md",
                "logo.png.md"
            ]
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_keeps_an_image_an_image() {
        let dir = unique_tmp("rename_image");
        let root = dir.to_string_lossy().to_string();
        fs::write(dir.join("photo.jpeg"), "x").unwrap();
        let path = dir.join("photo.jpeg").to_string_lossy().to_string();
        // Another image's extension is taken; a document's is part of the name.
        let renamed = rename_path(path, "photo.jpg".to_string(), root.clone()).unwrap();
        assert!(renamed.ends_with("photo.jpg"));
        let renamed = rename_path(renamed, "notes.md".to_string(), root.clone()).unwrap();
        assert!(renamed.ends_with("notes.md.jpg"));
        assert_eq!(listed(&dir), ["notes.md.jpg"]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_takes_a_files_own_extension_as_typed() {
        let dir = unique_tmp("rename_own_ext");
        let root = dir.to_string_lossy().to_string();
        // Neither a document nor an image, so only the file's own extension is one.
        let json = Path::new("notes.json");
        assert!(!crate::is_supported_file(json) && !crate::is_image_file(json));
        fs::write(dir.join("notes.json"), "x").unwrap();
        let path = dir.join("notes.json").to_string_lossy().to_string();
        let renamed = rename_path(path, "todo.JSON".to_string(), root.clone()).unwrap();
        assert!(renamed.ends_with("todo.JSON"));
        let renamed = rename_path(renamed, "todo v1.2".to_string(), root.clone()).unwrap();
        assert!(renamed.ends_with("todo v1.2.JSON"));
        assert_eq!(listed(&dir), ["todo v1.2.JSON"]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_treats_a_plugin_file_type_as_a_document() {
        let dir = unique_tmp("rename_plugin_type");
        let root = dir.to_string_lossy().to_string();
        let note = create_note(root.clone(), root.clone()).unwrap();
        let rename = |path: &str, name: &str| {
            rename_with_types(path, name, &root, &["excalidraw", "puml"]).unwrap()
        };

        // The preview the tree asks for first names it, and moves nothing.
        let app = app_with_root(&root);
        let (grants, store) = (app.state::<GrantRegistry>(), app.state::<VaultStore>());
        let preview = block_on(super::rename_path(
            note.clone(),
            "drawing.excalidraw".to_string(),
            root.clone(),
            true,
            vec!["excalidraw".to_string()],
            grants,
            store,
        ))
        .unwrap();
        assert_eq!(Path::new(&preview.new_path), dir.join("drawing.excalidraw"));
        assert_eq!(listed(&dir), ["Untitled.md"]);

        // How the tree makes one: a new note named for the type, left empty.
        let drawing = rename(&note, "drawing.excalidraw");
        assert_eq!(Path::new(&drawing), dir.join("drawing.excalidraw"));
        assert_eq!(fs::read_to_string(&drawing).unwrap(), "");
        // And back, to another plugin type, in any case.
        let notes = rename(&drawing, "notes.md");
        assert!(notes.ends_with("notes.md"));
        let plan = rename(&notes, "Plan.EXCALIDRAW");
        assert!(plan.ends_with("Plan.EXCALIDRAW"));
        let flow = rename(&plan, "flow.puml");
        assert!(flow.ends_with("flow.puml"));
        // A plain name keeps the type, and an image's extension is part of the name.
        let flow = rename(&flow, "flow v1.2");
        assert!(flow.ends_with("flow v1.2.puml"));
        let logo = rename(&flow, "logo.png");
        assert!(logo.ends_with("logo.png.puml"));
        assert_eq!(listed(&dir), ["logo.png.puml"]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_without_the_plugin_type_keeps_the_extension() {
        let dir = unique_tmp("rename_unlisted_type");
        let root = dir.to_string_lossy().to_string();
        let note = create_note(root.clone(), root.clone()).unwrap();

        // No plugin registered the type, or only another one: as before.
        let renamed = rename_with_types(&note, "drawing.excalidraw", &root, &[]).unwrap();
        assert!(renamed.ends_with("drawing.excalidraw.md"));
        let renamed = rename_with_types(&renamed, "sketch.excalidraw", &root, &["puml"]).unwrap();
        assert!(renamed.ends_with("sketch.excalidraw.md"));
        // A file of the type, once its plugin is gone, keeps its own extension.
        let old = dir.join("old.excalidraw").to_string_lossy().to_string();
        fs::write(&old, "{}").unwrap();
        let renamed = rename_with_types(&old, "notes.md", &root, &[]).unwrap();
        assert!(renamed.ends_with("notes.md.excalidraw"));
        // A listed `git` makes no name git's: `.git` has no extension to take.
        let types = ["git", "excalidraw"];
        let renamed = rename_with_types(&renamed, ".git", &root, &types).unwrap();
        assert!(renamed.ends_with(".git.excalidraw"));
        assert_eq!(listed(&dir), [".git.excalidraw", "sketch.excalidraw.md"]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_refuses_a_forged_plugin_type_list() {
        let dir = unique_tmp("rename_forged_types");
        let root = dir.to_string_lossy().to_string();
        let note = dir.join("note.md").to_string_lossy().to_string();
        let missing = dir.join("gone.md").to_string_lossy().to_string();
        fs::write(&note, "x").unwrap();

        // Every malformed shape is in `checked_extensions`' own test. The list
        // is judged before the entry is looked up, so a missing one reports it too.
        for path in [&note, &missing] {
            let err = rename_with_types(path, "x.excalidraw", &root, &["excalidraw", "../md"]);
            let err = err.unwrap_err();
            assert!(err.starts_with("Invalid file type extension"), "{err}");
        }
        assert_eq!(listed(&dir), ["note.md"]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_with_plugin_types_is_denied_without_a_grant() {
        let dir = unique_tmp("rename_types_denied");
        let note = dir.join("note.md");
        fs::write(&note, "x").unwrap();
        let app = mock_app();
        app.manage(GrantRegistry::default());
        app.manage(VaultStore::default());

        // The grant is judged before the list, so a forged one reports it too.
        for extensions in [vec!["excalidraw"], vec!["../x"]] {
            let (grants, store) = (app.state::<GrantRegistry>(), app.state::<VaultStore>());
            let result = block_on(super::rename_path(
                note.to_string_lossy().to_string(),
                "drawing.excalidraw".to_string(),
                dir.to_string_lossy().to_string(),
                false,
                extensions.iter().map(|ext| ext.to_string()).collect(),
                grants,
                store,
            ));
            let err = result.map(|done| done.new_path).unwrap_err();
            assert!(err.starts_with("path is outside the allowed workspaces and files:"));
        }
        assert_eq!(listed(&dir), ["note.md"]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_folder_has_no_extension() {
        let root = unique_tmp("rename_folder");
        let root_s = root.to_string_lossy().to_string();
        let folder = create_folder(root_s.clone(), root_s.clone()).unwrap();
        let renamed = rename_path(folder, "Archive".to_string(), root_s.clone()).unwrap();
        assert!(renamed.ends_with("Archive"));
        assert!(Path::new(&renamed).is_dir());
        // A dot in a folder's name splits nothing off: a collision counts after it.
        fs::create_dir(root.join("v1.2")).unwrap();
        let renamed = rename_path(renamed, "v1.2".to_string(), root_s.clone()).unwrap();
        assert!(renamed.ends_with("v1.2 1"));
        // Nor is what precedes the dot the name it already has.
        let renamed = rename_path(renamed, "v1".to_string(), root_s.clone()).unwrap();
        assert_eq!(Path::new(&renamed), root.join("v1"));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rename_drops_the_trailing_dots_and_spaces_windows_would() {
        let root = unique_tmp("rename_trailing");
        let root_s = root.to_string_lossy().to_string();
        let folder = create_folder(root_s.clone(), root_s.clone()).unwrap();
        let renamed = rename_path(folder, "Drafts. .".to_string(), root_s.clone()).unwrap();
        assert_eq!(Path::new(&renamed), root.join("Drafts"));
        // The name it has is no collision with itself.
        let again = rename_path(renamed.clone(), "Drafts.".to_string(), root_s.clone()).unwrap();
        assert_eq!(again, renamed);
        // Nothing but dots leaves no name at all.
        let nameless = rename_path(renamed, "...".to_string(), root_s.clone());
        assert_eq!(nameless.unwrap_err(), "Name is empty");

        fs::write(root.join("LICENSE"), "x").unwrap();
        let license = root.join("LICENSE").to_string_lossy().to_string();
        let renamed = rename_path(license, "COPYING.".to_string(), root_s).unwrap();
        assert_eq!(Path::new(&renamed), root.join("COPYING"));
        assert_eq!(listed(&root), ["COPYING", "Drafts"]);
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn rename_to_a_name_only_unix_holds_that_it_already_has_is_a_noop() {
        // The rename box offers a folder's whole name and a file's stem:
        // committing either unchanged must not tidy it into another name.
        let root = unique_tmp("rename_unix_noop");
        let root_s = root.to_string_lossy().to_string();
        fs::create_dir(root.join("Acme Inc.")).unwrap();
        fs::write(root.join("Why?.md"), "x").unwrap();
        for (name, offered) in [("Acme Inc.", "Acme Inc."), ("Why?.md", "Why?")] {
            let entry = root.join(name).to_string_lossy().to_string();
            let renamed = rename_path(entry.clone(), offered.to_string(), root_s.clone()).unwrap();
            assert_eq!(renamed, entry);
        }
        // A file that ends in a dot has no extension to keep.
        fs::write(root.join("notes."), "x").unwrap();
        let dotted = root.join("notes.").to_string_lossy().to_string();
        let renamed = rename_path(dotted, "other".to_string(), root_s).unwrap();
        assert_eq!(Path::new(&renamed), root.join("other"));
        assert_eq!(listed(&root), ["Acme Inc.", "Why?.md", "other"]);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rename_to_same_name_is_a_noop() {
        let dir = unique_tmp("rename_noop");
        let root = dir.to_string_lossy().to_string();
        fs::write(dir.join("note.md"), "body").unwrap();
        let path = dir.join("note.md").to_string_lossy().to_string();
        // Typing the name without its extension resolves to the same file.
        let renamed = rename_path(path.clone(), "note".to_string(), root.clone()).unwrap();
        assert_eq!(renamed, path);
        assert!(dir.join("note.md").is_file());
        assert!(!dir.join("note 1.md").exists());
        // So does the stem the rename box offers, whatever follows its last dot:
        // no type, or one that would win if it were typed afresh.
        for (name, offered) in [("Trip v1.2.md", "Trip v1.2"), ("flow.d2.md", "flow.d2")] {
            fs::write(dir.join(name), "body").unwrap();
            let dotted = dir.join(name).to_string_lossy().to_string();
            let renamed = rename_path(dotted.clone(), offered.to_string(), root.clone()).unwrap();
            assert_eq!(renamed, dotted);
        }
        assert_eq!(listed(&dir), ["Trip v1.2.md", "flow.d2.md", "note.md"]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_changes_only_the_case_of_a_name() {
        // Where the filesystem ignores case, the new name already reaches the
        // entry, which is neither an entry in the way nor the name it has.
        let dir = unique_tmp("rename_case");
        let root = dir.to_string_lossy().to_string();
        fs::write(dir.join("Note.md"), "body").unwrap();
        fs::create_dir(dir.join("Docs")).unwrap();
        fs::write(dir.join("Docs").join("inner.md"), "inner").unwrap();
        let path = |name: &str| dir.join(name).to_string_lossy().to_string();

        // The preview the tree asks for first names the same path, and moves nothing.
        let app = app_with_root(&root);
        let (grants, store) = (app.state::<GrantRegistry>(), app.state::<VaultStore>());
        let preview = block_on(super::rename_path(
            path("Note.md"),
            "note".to_string(),
            root.clone(),
            true,
            Vec::new(),
            grants,
            store,
        ))
        .unwrap();
        assert_eq!(Path::new(&preview.new_path), dir.join("note.md"));
        assert_eq!(listed(&dir), ["Docs", "Note.md"]);

        let note = rename_path(path("Note.md"), "note".to_string(), root.clone()).unwrap();
        assert_eq!(Path::new(&note), dir.join("note.md"));
        assert_eq!(listed(&dir), ["Docs", "note.md"]);
        assert_eq!(fs::read_to_string(&note).unwrap(), "body");

        let folder = rename_path(path("Docs"), "docs".to_string(), root).unwrap();
        assert_eq!(Path::new(&folder), dir.join("docs"));
        assert_eq!(listed(&dir), ["docs", "note.md"]);
        assert_eq!(listed(&dir.join("docs")), ["inner.md"]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_onto_another_entry_for_the_same_file_keeps_both() {
        // A hard link opens the file the note opens, and where the filesystem
        // ignores case so does its name in other letters. It is still another
        // entry, which a rename onto it would remove.
        let dir = unique_tmp("rename_alias");
        let root = dir.to_string_lossy().to_string();
        let note = dir.join("Note.md");
        fs::write(&note, "body").unwrap();
        fs::hard_link(&note, dir.join("Alias.md")).unwrap();

        let renamed = rename_path(
            note.to_string_lossy().to_string(),
            "alias".to_string(),
            root,
        )
        .unwrap();

        let names = listed(&dir);
        assert_eq!(names.len(), 2, "{names:?}");
        assert!(names.contains(&"Alias.md".to_string()), "{names:?}");
        assert!(Path::new(&renamed).is_file());
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn rename_of_a_link_onto_its_targets_name_in_other_letters_keeps_the_target() {
        // The link and the name both open the target, but the name is the
        // target's own: renaming the link there would replace the file.
        let dir = unique_tmp("rename_link_target");
        let root = dir.to_string_lossy().to_string();
        fs::write(dir.join("Real.md"), "body").unwrap();
        std::os::unix::fs::symlink(dir.join("Real.md"), dir.join("link.md")).unwrap();

        let link = dir.join("link.md").to_string_lossy().to_string();
        rename_path(link, "real".to_string(), root).unwrap();

        assert_eq!(fs::read_to_string(dir.join("Real.md")).unwrap(), "body");
        assert_eq!(listed(&dir).len(), 2);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_file_without_extension() {
        let dir = unique_tmp("rename_noext");
        let root = dir.to_string_lossy().to_string();
        fs::write(dir.join("LICENSE"), "x").unwrap();
        let renamed = rename_path(
            dir.join("LICENSE").to_string_lossy().to_string(),
            "COPYING".to_string(),
            root.clone(),
        )
        .unwrap();
        assert!(renamed.ends_with("COPYING"));
        assert!(!renamed.ends_with(".md"));
        assert!(Path::new(&renamed).is_file());
        // With no extension to keep, a typed one is taken as one.
        fs::write(dir.join("NOTICE.txt"), "x").unwrap();
        let renamed = rename_path(renamed, "NOTICE.txt".to_string(), root.clone()).unwrap();
        assert!(renamed.ends_with("NOTICE 1.txt"));
        let _ = fs::remove_dir_all(&dir);
    }
}
