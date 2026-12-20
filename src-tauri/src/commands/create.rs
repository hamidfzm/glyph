//! Create, rename, and delete entries from the file-tree menu.
//!
//! Every path is validated to live inside the workspace `root` (after
//! canonicalization) so a crafted `dir`/`path` can't touch anything outside the
//! open workspace. New entries get collision-safe default names; the frontend
//! then lets the user rename them inline, and confirms before deleting.

use serde::Serialize;
use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::State;

use crate::extensions::{checked_extensions, has_extension};
use crate::grants::{self, names_git_dir, GrantRegistry, TRIMMED_BY_WIN32};
use crate::vault::{relocate, respelled, Relink, VaultStore};

const DEFAULT_NOTE_STEM: &str = "Untitled";
const DEFAULT_FOLDER_NAME: &str = "Untitled Folder";
/// A blank but spec-valid JSON Canvas, so the new file opens as an empty board
/// rather than tripping the parser.
const EMPTY_CANVAS: &str = "{\n\t\"nodes\": [],\n\t\"edges\": []\n}\n";

/// Resolve `target_parent`, which must be a directory inside `root`. Both are
/// canonicalized so `..` segments and symlinks can't escape the workspace.
/// The registry sees the path first: only `root` has been through it.
fn ensure_dir_within_root(
    grants: &GrantRegistry,
    target_parent: &Path,
    root: &Path,
) -> Result<PathBuf, String> {
    grants.refuse_remote(target_parent)?;
    let parent = grants::resolve(target_parent)?.map_err(|e| format!("Invalid directory: {e}"))?;
    let root = root
        .canonicalize()
        .map_err(|e| format!("Invalid workspace root: {e}"))?;
    if !parent.starts_with(&root) {
        return Err("Refusing to write outside the workspace".to_string());
    }
    refuse_git_dir(&parent, &root)?;
    Ok(parent)
}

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

/// The file tree never reaches into the workspace's `.git` directory: a
/// hook planted there runs at the user's next commit (see
/// `GrantRegistry::ensure_writable`).
fn refuse_git_dir(canonical: &Path, root: &Path) -> Result<(), String> {
    if names_git_dir(canonical.strip_prefix(root).unwrap_or(canonical)) {
        return Err("Refusing to touch the workspace's .git directory".to_string());
    }
    Ok(())
}

/// The name a rename or a move lands on may not be `.git`, in any case and
/// whatever dots and spaces it ends in. The folder it lands in has a check of its own, so only the name can make it
/// git's: a folder renamed `.git` turns a `hooks/pre-commit` written beside it
/// as an ordinary file into the one git runs at the user's next commit, and a
/// file so named is a gitfile that sends git to whatever directory it names.
fn refuse_git_name(target: &Path) -> Result<(), String> {
    let name = target.file_name().unwrap_or_default();
    if names_git_dir(Path::new(name)) {
        return Err("Refusing to name an entry .git".to_string());
    }
    Ok(())
}

/// Canonicalize an existing `target` and require it to sit strictly inside
/// `root`. Checking only the parent is not enough: `<root>/..` has parent
/// `<root>` and would pass, and a symlink inside the workspace can resolve to
/// a path outside it.
fn ensure_entry_inside_root(
    grants: &GrantRegistry,
    target: &Path,
    root: &Path,
) -> Result<PathBuf, String> {
    grants.refuse_remote(target)?;
    let canonical = grants::resolve(target)?.map_err(|e| format!("Invalid path: {e}"))?;
    let root = root
        .canonicalize()
        .map_err(|e| format!("Invalid workspace root: {e}"))?;
    if canonical == root || !canonical.starts_with(&root) {
        return Err("Refusing to write outside the workspace".to_string());
    }
    refuse_git_dir(&canonical, &root)?;
    Ok(canonical)
}

/// Pick the first non-colliding name in `dir` built from `stem`/`ext`:
/// `Untitled.md`, `Untitled 1.md`, … (or `Untitled Folder`, `Untitled Folder 1`).
/// A link whose target is missing still holds its name: `exists()` would call
/// it free, and the write that follows would create the target.
fn unique_path(dir: &Path, stem: &str, ext: Option<&str>) -> PathBuf {
    let build = |name: String| -> PathBuf {
        match ext {
            Some(ext) => dir.join(format!("{name}.{ext}")),
            None => dir.join(name),
        }
    };
    let mut candidate = build(stem.to_string());
    let mut n = 1;
    while candidate.symlink_metadata().is_ok() {
        candidate = build(format!("{stem} {n}"));
        n += 1;
    }
    candidate
}

/// What a file name may not hold: directory separators, and the characters
/// that are illegal on Windows.
pub(crate) const UNSAFE_NAME_CHARS: [char; 9] = ['/', '\\', ':', '*', '?', '"', '<', '>', '|'];

/// Reduce a user-typed name to a single safe path component: drops the
/// characters a name may not hold, trims whitespace.
fn sanitize_name(name: &str) -> String {
    name.chars()
        .filter(|c| !UNSAFE_NAME_CHARS.contains(c))
        .collect::<String>()
        .trim()
        .to_string()
}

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

#[cfg(not(any(target_os = "macos", target_os = "android", target_os = "ios")))]
fn move_to_trash(target: &Path) -> Result<(), String> {
    trash::delete(target).map_err(|e| e.to_string())
}

// The crate's default on macOS scripts Finder, which needs the user's leave to
// control it (Apple Events); the file manager call needs none.
#[cfg(target_os = "macos")]
fn move_to_trash(target: &Path) -> Result<(), String> {
    use trash::macos::{DeleteMethod, TrashContextExtMacos};
    let mut trash = trash::TrashContext::new();
    trash.set_delete_method(DeleteMethod::NsFileManager);
    trash.delete(target).map_err(|e| e.to_string())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
fn move_to_trash(target: &Path) -> Result<(), String> {
    erase(target)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::test_support::{in_vault, link_folder};
    use std::time::{SystemTime, UNIX_EPOCH};
    use tauri::async_runtime::block_on;
    use tauri::test::{mock_app, MockRuntime};
    use tauri::Manager;

    fn app_with_root(root: &str) -> tauri::App<MockRuntime> {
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
    fn create_note(dir: String, root: String) -> Result<String, String> {
        let app = app_with_root(&root);
        super::create_note(dir, root, app.state::<GrantRegistry>())
    }

    fn create_canvas(dir: String, root: String) -> Result<String, String> {
        let app = app_with_root(&root);
        super::create_canvas(dir, root, app.state::<GrantRegistry>())
    }

    fn create_folder(dir: String, root: String) -> Result<String, String> {
        let app = app_with_root(&root);
        super::create_folder(dir, root, app.state::<GrantRegistry>())
    }

    fn rename_path(path: String, new_name: String, root: String) -> Result<String, String> {
        rename_with_types(&path, &new_name, &root, &[])
    }

    /// A rename from a window whose plugins registered `extensions`.
    fn rename_with_types(
        path: &str,
        new_name: &str,
        root: &str,
        extensions: &[&str],
    ) -> Result<String, String> {
        let app = app_with_root(root);
        let (grants, store) = (app.state::<GrantRegistry>(), app.state::<VaultStore>());
        block_on(super::rename_path(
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

    fn duplicate_path(path: String, root: String) -> Result<String, String> {
        let app = app_with_root(&root);
        super::duplicate_path(path, root, app.state::<GrantRegistry>())
    }

    fn move_path(from: String, to_dir: String, root: String) -> Result<String, String> {
        let app = app_with_root(&root);
        let (grants, store) = (app.state::<GrantRegistry>(), app.state::<VaultStore>());
        block_on(super::move_path(from, to_dir, root, false, grants, store))
            .map(|done| done.new_path)
    }

    // Erases rather than trashing, so the guard tests below never put a
    // fixture in the real Trash. The trash step itself is driven through
    // `delete_entry` with a stand-in.
    fn delete_path(path: String, root: String) -> Result<(), String> {
        let app = app_with_root(&root);
        block_on(super::delete_path(
            path,
            root,
            Some(true),
            app.state::<GrantRegistry>(),
        ))
        .map(|_| ())
    }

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
    fn mutating_commands_never_reach_into_the_git_directory() {
        let outer = unique_tmp("git_dir");
        let ws = outer.join("ws");
        let hooks = ws.join(".git").join("hooks");
        fs::create_dir_all(&hooks).unwrap();
        fs::write(ws.join("note.md"), "x").unwrap();
        fs::write(hooks.join("pre-commit"), "#!/bin/sh\n").unwrap();
        let root = ws.to_string_lossy().to_string();
        let s = |p: &Path| p.to_string_lossy().to_string();

        // Into it: a note moved under hooks/ runs at the user's next commit.
        let err = move_path(s(&ws.join("note.md")), s(&hooks), root.clone()).unwrap_err();
        assert!(err.contains(".git"), "{err}");
        assert!(ws.join("note.md").exists());
        assert!(create_note(s(&hooks), root.clone()).is_err());
        assert!(create_folder(s(&ws.join(".git")), root.clone()).is_err());
        // Within it: a hook renamed or copied is still a hook.
        let hook = s(&hooks.join("pre-commit"));
        assert!(rename_path(hook.clone(), "post-commit".into(), root.clone()).is_err());
        assert!(duplicate_path(hook.clone(), root.clone()).is_err());
        assert!(delete_path(hook, root).is_err());
        assert!(hooks.join("pre-commit").exists());
        let _ = fs::remove_dir_all(&outer);
    }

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
    fn mutating_commands_refuse_the_workspace_parent_named_via_dot_dot() {
        let outer = unique_tmp("mutate_parent");
        let ws = outer.join("ws");
        fs::create_dir_all(&ws).unwrap();
        let root = ws.to_string_lossy().to_string();
        let evil = ws.join("..").to_string_lossy().to_string();

        assert!(rename_path(evil.clone(), "x".to_string(), root.clone()).is_err());
        assert!(duplicate_path(evil.clone(), root.clone()).is_err());
        assert!(move_path(evil, root.clone(), root).is_err());
        assert!(outer.exists());
        let _ = fs::remove_dir_all(&outer);
    }

    #[cfg(unix)]
    #[test]
    fn mutating_commands_refuse_a_symlink_source_that_resolves_outside() {
        let outer = unique_tmp("symlink_source");
        let ws = outer.join("ws");
        fs::create_dir_all(&ws).unwrap();
        fs::write(outer.join("secret.txt"), "s").unwrap();
        std::os::unix::fs::symlink(outer.join("secret.txt"), ws.join("link.txt")).unwrap();
        let root = ws.to_string_lossy().to_string();
        let link = ws.join("link.txt").to_string_lossy().to_string();

        assert!(rename_path(link.clone(), "x".to_string(), root.clone()).is_err());
        assert!(duplicate_path(link.clone(), root.clone()).is_err());
        assert!(move_path(link.clone(), root.clone(), root.clone()).is_err());
        assert!(delete_path(link, root).is_err());
        assert!(!ws.join("link copy.txt").exists());
        assert!(outer.join("secret.txt").exists());
        let _ = fs::remove_dir_all(&outer);
    }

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

    // The second path of each command meets the registry before any lookup,
    // as `root` does.
    #[cfg(windows)]
    #[test]
    fn a_network_or_device_path_is_never_looked_up() {
        let ws = unique_tmp("remote");
        fs::write(ws.join("a.md"), "").unwrap();
        let root = ws.to_string_lossy().to_string();
        let note = ws.join("a.md").to_string_lossy().to_string();

        for remote in crate::grants::NEVER_LOOKED_UP {
            let remote = remote.to_string();
            let refusals = [
                create_note(remote.clone(), root.clone()).unwrap_err(),
                create_canvas(remote.clone(), root.clone()).unwrap_err(),
                create_folder(remote.clone(), root.clone()).unwrap_err(),
                rename_path(remote.clone(), "x".to_string(), root.clone()).unwrap_err(),
                duplicate_path(remote.clone(), root.clone()).unwrap_err(),
                move_path(remote.clone(), root.clone(), root.clone()).unwrap_err(),
                move_path(note.clone(), remote.clone(), root.clone()).unwrap_err(),
                delete_path(remote, root.clone()).unwrap_err(),
            ];
            for refusal in refusals {
                assert!(refusal.contains("never looked up"), "{refusal}");
            }
        }
        let _ = fs::remove_dir_all(&ws);
    }

    #[cfg(windows)]
    fn junction(link: &Path, target: &Path) {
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

    #[cfg(windows)]
    #[test]
    fn junction_sources_and_entries_are_refused() {
        let outer = unique_tmp("junction");
        let ws = outer.join("ws");
        let docs = ws.join("Docs");
        let secret = outer.join("secret");
        fs::create_dir_all(&docs).unwrap();
        fs::create_dir_all(&secret).unwrap();
        fs::write(secret.join("secret.md"), "s").unwrap();
        junction(&ws.join("innocent"), &secret);
        junction(&docs.join("nested"), &secret);
        let root = ws.to_string_lossy().to_string();
        let link = ws.join("innocent").to_string_lossy().to_string();

        assert!(rename_path(link.clone(), "x".to_string(), root.clone()).is_err());
        assert!(duplicate_path(link.clone(), root.clone()).is_err());
        assert!(move_path(link.clone(), root.clone(), root.clone()).is_err());
        assert!(delete_path(link, root.clone()).is_err());
        let err = duplicate_path(docs.to_string_lossy().to_string(), root).unwrap_err();

        assert!(err.contains("symlink"), "{err}");
        assert!(!ws.join("Docs copy").exists());
        assert!(secret.join("secret.md").exists());
        let _ = fs::remove_dir_all(&outer);
    }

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

    // No prefix needed: `out ` opens `out` as the last name of a path, and
    // itself once a name follows it.
    #[cfg(windows)]
    #[test]
    fn a_folder_is_not_used_under_a_spelling_that_leads_elsewhere_inside_it() {
        let outer = unique_tmp("spaced");
        let (ws, outside) = (outer.join("ws"), outer.join("outside"));
        fs::create_dir_all(ws.join("out")).unwrap();
        fs::create_dir(&outside).unwrap();
        fs::write(outside.join("secret.md"), "s").unwrap();
        fs::write(ws.join("note.md"), "x").unwrap();
        let resolved = ws.canonicalize().unwrap();
        junction(&ws.join("link"), &outside);
        fs::rename(resolved.join("link"), resolved.join("out ")).unwrap();
        let sibling = resolved.with_file_name("ws ");
        fs::create_dir(&sibling).unwrap();

        let root = ws.to_string_lossy().to_string();
        let note = ws.join("note.md").to_string_lossy().to_string();
        for spelled in [ws.join("out "), outer.join("ws ")] {
            let spelled = spelled.to_string_lossy().to_string();
            let refusals = [
                create_note(spelled.clone(), root.clone()).unwrap_err(),
                create_canvas(spelled.clone(), root.clone()).unwrap_err(),
                create_folder(spelled.clone(), root.clone()).unwrap_err(),
                move_path(note.clone(), spelled.clone(), root.clone()).unwrap_err(),
                rename_path(spelled.clone(), "x".to_string(), root.clone()).unwrap_err(),
                duplicate_path(spelled.clone(), root.clone()).unwrap_err(),
                delete_path(spelled, root.clone()).unwrap_err(),
            ];
            for refusal in refusals {
                assert!(refusal.contains("a dot or a space"), "{refusal}");
            }
        }
        assert_eq!(listed(&outside), ["secret.md"]);
        assert!(listed(&sibling).is_empty());
        assert_eq!(listed(&ws), ["note.md", "out", "out "]);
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

    fn unique_tmp(name: &str) -> PathBuf {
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
    fn a_link_to_a_missing_target_still_holds_its_name() {
        let outer = unique_tmp("dangling_name");
        let ws = outer.join("ws");
        fs::create_dir_all(&ws).unwrap();
        let note = ws.join("real.md");
        fs::write(&note, "x").unwrap();
        // Each name a command would pick first is a link out of the workspace
        // whose target is missing, so writing to that name would create it.
        for name in [
            "Untitled.md",
            "Untitled.canvas",
            "Untitled Folder",
            "real copy.md",
            "taken.md",
        ] {
            let target = outer.join(format!("planted {name}"));
            link_folder(&target, &ws.join(name));
        }
        let root = ws.to_string_lossy().to_string();
        let note = note.to_string_lossy().to_string();

        for (created, next_free_name) in [
            (create_note(root.clone(), root.clone()), "Untitled 1.md"),
            (
                create_canvas(root.clone(), root.clone()),
                "Untitled 1.canvas",
            ),
            (
                create_folder(root.clone(), root.clone()),
                "Untitled Folder 1",
            ),
            (duplicate_path(note.clone(), root.clone()), "real copy 1.md"),
            (rename_path(note, "taken".to_string(), root), "taken 1.md"),
        ] {
            let path = created.unwrap();
            assert!(path.ends_with(next_free_name), "{path}");
        }
        // Only the workspace: no link was followed to its target.
        assert_eq!(fs::read_dir(&outer).unwrap().count(), 1);
        let _ = fs::remove_dir_all(&outer);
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
    fn a_dry_run_is_denied_without_a_grant_and_otherwise_moves_nothing() {
        let dir = unique_tmp("dry_run");
        let root = dir.to_string_lossy().to_string();
        let note = dir.join("note.md").to_string_lossy().to_string();
        let sub = dir.join("sub").to_string_lossy().to_string();
        fs::create_dir(&sub).unwrap();
        fs::write(&note, "x").unwrap();

        let ungranted = mock_app();
        ungranted.manage(GrantRegistry::default());
        ungranted.manage(VaultStore::default());
        let (grants, store) = (
            ungranted.state::<GrantRegistry>(),
            ungranted.state::<VaultStore>(),
        );
        let renamed = block_on(super::rename_path(
            note.clone(),
            "y".into(),
            root.clone(),
            true,
            Vec::new(),
            grants.clone(),
            store.clone(),
        ));
        let moved = block_on(super::move_path(
            note.clone(),
            sub.clone(),
            root.clone(),
            true,
            grants,
            store,
        ));
        for denied in [
            renamed.map(|done| done.new_path),
            moved.map(|done| done.new_path),
        ] {
            assert!(denied
                .unwrap_err()
                .starts_with("path is outside the allowed workspaces"));
        }

        let app = app_with_root(&root);
        let (grants, store) = (app.state::<GrantRegistry>(), app.state::<VaultStore>());
        let renamed = block_on(super::rename_path(
            note.clone(),
            "y".into(),
            root.clone(),
            true,
            Vec::new(),
            grants.clone(),
            store.clone(),
        ))
        .unwrap();
        let moved = block_on(super::move_path(note, sub, root, true, grants, store)).unwrap();
        assert!(renamed.new_path.ends_with("y.md"));
        assert_eq!(Path::new(&moved.new_path), dir.join("sub").join("note.md"));
        assert!(dir.join("note.md").is_file());
        assert!(!dir.join("y.md").exists());
        assert!(!dir.join("sub").join("note.md").exists());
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

    #[test]
    fn unique_path_keeps_counting_past_existing_collisions() {
        let dir = unique_tmp("unique_counter");
        fs::write(dir.join("Untitled.md"), "x").unwrap();
        fs::write(dir.join("Untitled 1.md"), "x").unwrap();

        // Two collisions deep: the counter must advance monotonically.
        let next = unique_path(&dir, "Untitled", Some("md"));
        assert_eq!(next, dir.join("Untitled 2.md"));

        let _ = fs::remove_dir_all(&dir);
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

    /// The names `dir` lists, as the disk spells them.
    fn listed(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        names.sort();
        names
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

    // An async command's IPC marshalling is generated at its attribute line and
    // only runs for a real IPC message, so rename, move and delete go through one here.
    #[test]
    fn rename_and_move_answer_over_ipc() {
        use serde_json::{json, Value};
        use tauri::test::{get_ipc_response, mock_builder, mock_context, noop_assets, INVOKE_KEY};
        use tauri::webview::InvokeRequest;
        use tauri::WebviewWindowBuilder;

        let dir = unique_tmp("ipc");
        fs::create_dir(dir.join("sub")).unwrap();
        fs::write(dir.join("note.md"), "x").unwrap();
        let root = dir.to_string_lossy().to_string();
        let note = dir.join("note.md").to_string_lossy().to_string();
        let sub = dir.join("sub").to_string_lossy().to_string();

        let app = mock_builder()
            .invoke_handler(tauri::generate_handler![
                super::rename_path,
                super::move_path,
                super::delete_path
            ])
            .build(mock_context(noop_assets()))
            .expect("mock app builds");
        let webview = WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .expect("webview builds");
        let request = |cmd: &str, args: Value| {
            #[cfg(any(windows, target_os = "android"))]
            let url = "http://tauri.localhost";
            #[cfg(not(any(windows, target_os = "android")))]
            let url = "tauri://localhost";
            InvokeRequest {
                cmd: cmd.into(),
                callback: tauri::ipc::CallbackFn(0),
                error: tauri::ipc::CallbackFn(1),
                url: url.parse().unwrap(),
                body: tauri::ipc::InvokeBody::Json(args),
                headers: Default::default(),
                invoke_key: INVOKE_KEY.to_string(),
            }
        };
        let call = |cmd: &str, args: Value| -> Value {
            get_ipc_response(&webview, request(cmd, args))
                .expect("ipc call succeeds")
                .deserialize()
                .expect("response deserialises")
        };
        let refused =
            |cmd: &str, args: Value| get_ipc_response(&webview, request(cmd, args)).is_err();
        // Codecov counts each attribute line by the macro's branch for state not yet managed.
        assert!(refused(
            "delete_path",
            json!({ "path": note, "root": root, "permanent": true })
        ));
        app.manage(GrantRegistry::default());
        assert!(refused(
            "rename_path",
            json!({ "path": note, "newName": "x", "root": root, "dryRun": true, "extensions": [] })
        ));
        assert!(refused(
            "move_path",
            json!({ "from": note, "toDir": sub, "root": root, "dryRun": true })
        ));
        app.manage(VaultStore::default());
        app.state::<GrantRegistry>().grant_workspace(&dir).unwrap();

        let preview = call(
            "rename_path",
            json!({ "path": note, "newName": "renamed", "root": root, "dryRun": true, "extensions": [] }),
        );
        assert!(preview["newPath"].as_str().unwrap().ends_with("renamed.md"));
        assert!(dir.join("note.md").is_file());

        // A missing argument and an ungranted root are refused over IPC as well.
        let outside = unique_tmp("ipc_outside");
        let outside_root = outside.to_string_lossy().to_string();
        assert!(refused(
            "rename_path",
            json!({ "path": note, "newName": "x", "root": root, "dryRun": true })
        ));
        assert!(refused(
            "move_path",
            json!({ "from": note, "toDir": sub, "root": outside_root, "dryRun": true })
        ));
        let _ = fs::remove_dir_all(&outside);

        let moved = call(
            "move_path",
            json!({ "from": note, "toDir": sub, "root": root, "dryRun": false }),
        );
        assert_eq!(
            Path::new(moved["newPath"].as_str().unwrap()),
            dir.join("sub").join("note.md")
        );
        assert!(dir.join("sub").join("note.md").is_file());

        // An ungranted root is refused before the Trash is asked (`permanent`
        // left out is the Trash path); the erase leaves the Trash alone.
        let moved_note = dir
            .join("sub")
            .join("note.md")
            .to_string_lossy()
            .to_string();
        assert!(refused(
            "delete_path",
            json!({ "path": moved_note, "root": outside_root })
        ));
        assert!(dir.join("sub").join("note.md").is_file());
        let erased = call(
            "delete_path",
            json!({ "path": moved_note, "root": root, "permanent": true }),
        );
        assert_eq!(erased["outcome"], "gone");
        assert!(!dir.join("sub").join("note.md").exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
