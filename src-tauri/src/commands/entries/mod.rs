//! The file tree's entry commands: create, rename, duplicate, move, and
//! delete, one file each, and the path checks they share.
//!
//! Every path is validated to live inside the workspace `root` (after
//! canonicalization) so a crafted `dir`/`path` can't touch anything outside the
//! open workspace. New entries get collision-safe default names; the frontend
//! then lets the user rename them inline, and confirms before deleting.

use std::path::{Path, PathBuf};

use crate::grants::{self, names_git_dir, GrantRegistry};

pub mod create;
pub mod delete_path;
pub mod duplicate_path;
pub mod move_path;
pub mod rename_path;
#[cfg(test)]
mod test_support;
#[cfg(test)]
mod tests;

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
