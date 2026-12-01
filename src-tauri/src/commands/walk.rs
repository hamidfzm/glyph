use serde::Serialize;
use std::path::{Path, PathBuf};
use walkdir::{DirEntry, WalkDir};

use crate::grants::win32_rewrites;

pub(crate) const WALK_MAX_DEPTH: usize = 32;
pub(crate) const WALK_MAX_FILES: usize = 10_000;
pub(crate) const WALK_SKIP_DIRS: &[&str] = &[".git", "node_modules", "target", ".svn", ".hg"];
pub(crate) const SCAN_MAX_FILE_BYTES: u64 = 5 * 1024 * 1024;

/// Whether a workspace scan covered every file, returned alongside the items
/// so the UI can warn instead of presenting a truncated index as complete.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanStatus {
    pub truncated: bool,
    /// "fileLimit", "depthLimit", "linkLimit" or "unresolvedLimit"; None when
    /// the scan is complete.
    pub reason: Option<&'static str>,
    /// The configured cap behind the reported reason.
    pub limit: Option<usize>,
}

impl ScanStatus {
    pub fn complete() -> Self {
        Self {
            truncated: false,
            reason: None,
            limit: None,
        }
    }

    pub fn file_limit(limit: usize) -> Self {
        Self {
            truncated: true,
            reason: Some("fileLimit"),
            limit: Some(limit),
        }
    }

    pub fn depth_limit(limit: usize) -> Self {
        Self {
            truncated: true,
            reason: Some("depthLimit"),
            limit: Some(limit),
        }
    }

    /// A note held more links than the index keeps per note.
    pub fn link_limit(limit: usize) -> Self {
        Self {
            truncated: true,
            reason: Some("linkLimit"),
            limit: Some(limit),
        }
    }

    /// More links pointed at missing notes than the index lists.
    pub fn unresolved_limit(limit: usize) -> Self {
        Self {
            truncated: true,
            reason: Some("unresolvedLimit"),
            limit: Some(limit),
        }
    }
}

/// A file's modified time and size: what tells a second walk that the file
/// changed since the first.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct Stamp {
    modified: Option<std::time::SystemTime>,
    len: u64,
}

impl Stamp {
    pub(crate) fn written_after(&self, instant: std::time::SystemTime) -> bool {
        self.modified.is_some_and(|modified| modified > instant)
    }

    pub(crate) fn of(meta: &std::fs::Metadata) -> Self {
        Self {
            modified: meta.modified().ok(),
            len: meta.len(),
        }
    }
}

/// Shared workspace walker: bounded depth, no symlinks, no name Windows reads
/// as another, hidden and noisy directories skipped. Sorted by file name so
/// traversal order (and therefore which files a capped scan covers) is
/// deterministic across platforms.
pub(crate) fn workspace_walker(root: &Path, max_depth: usize) -> impl Iterator<Item = DirEntry> {
    WalkDir::new(root)
        .max_depth(max_depth)
        .follow_links(false)
        .sort_by_file_name()
        .into_iter()
        .filter_entry(|e| {
            // The root is the user's choice of folder, so its own name is
            // never a reason to skip it.
            if e.depth() == 0 {
                return true;
            }
            let name = e.file_name().to_string_lossy();
            if name.starts_with('.') || win32_rewrites(Path::new(e.file_name())) {
                return false;
            }
            if e.file_type().is_dir() && WALK_SKIP_DIRS.contains(&name.as_ref()) {
                return false;
            }
            true
        })
        .flatten()
}

/// Walk `root` for the files `accept` selects, within the scan caps, without
/// reading them: the read is most of the cost, and handing back paths lets the
/// caller spread it across threads. An oversized file still counts toward the
/// file cap but is left out, since the walk already holds its metadata.
pub(crate) fn collect_files(
    root: &Path,
    accept: fn(&Path) -> bool,
    max_files: usize,
    max_depth: usize,
) -> Result<(Vec<(PathBuf, Stamp)>, ScanStatus), String> {
    if !root.is_dir() {
        return Err(format!("Not a directory: {}", root.display()));
    }

    let mut status = ScanStatus::complete();
    let mut files = Vec::new();
    let mut counted = 0usize;
    for entry in workspace_walker(root, max_depth) {
        if entry.file_type().is_dir() {
            // A directory yielded at the depth cap is not descended into, so
            // its contents are missing from the index.
            if entry.depth() >= max_depth {
                status = ScanStatus::depth_limit(max_depth);
            }
            continue;
        }
        if !entry.file_type().is_file() || !accept(entry.path()) {
            continue;
        }
        if counted >= max_files {
            status = ScanStatus::file_limit(max_files);
            break;
        }
        counted += 1;

        // An unreadable stat leaves the file in: the read is the real gate,
        // and the size check is only there to skip the huge ones.
        let meta = entry.metadata().ok();
        if meta.as_ref().is_some_and(|m| m.len() > SCAN_MAX_FILE_BYTES) {
            continue;
        }
        let stamp = meta.as_ref().map(Stamp::of).unwrap_or_default();
        files.push((entry.into_path(), stamp));
    }

    Ok((files, status))
}

#[cfg(test)]
mod tests {
    use super::*;

    // Symlinks are not followed, so a linked note is yielded as a symlink entry
    // and must be skipped rather than read (it would otherwise be a way out of
    // the granted workspace). Unix-only: creating a symlink on Windows needs
    // elevation or Developer Mode.
    #[cfg(unix)]
    #[test]
    fn scan_markdown_files_skips_symlinked_entries() {
        let dir = std::env::temp_dir().join(format!("glyph_walk_symlink_{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        std::fs::write(dir.join("real.md"), "body").unwrap();
        let _ = std::os::unix::fs::symlink(dir.join("real.md"), dir.join("link.md"));

        let (files, status) = collect_files(
            &dir,
            crate::is_markdown_file,
            WALK_MAX_FILES,
            WALK_MAX_DEPTH,
        )
        .unwrap();
        let seen: Vec<String> = files
            .iter()
            .map(|(path, _)| path.file_name().unwrap().to_string_lossy().to_string())
            .collect();

        assert_eq!(seen, vec!["real.md"]);
        assert_eq!(status, ScanStatus::complete());

        let _ = std::fs::remove_dir_all(&dir);
    }

    // A folder Win32 reads as another can lead out through a link beside it.
    #[cfg(windows)]
    #[test]
    fn a_folder_win32_reads_as_another_is_not_walked() {
        use crate::vault::test_support::{link_folder, unique_tmp};
        let outer = unique_tmp("walk_dotted");
        let (ws, outside) = (outer.join("ws"), outer.join("outside"));
        std::fs::create_dir(&ws).unwrap();
        std::fs::create_dir(&outside).unwrap();
        std::fs::write(outside.join("secret.md"), "s").unwrap();
        std::fs::write(ws.join("note.md"), "x").unwrap();
        let resolved = ws.canonicalize().unwrap();
        std::fs::create_dir(resolved.join("out.")).unwrap();
        link_folder(&outside, &ws.join("out"));

        let (files, _) =
            collect_files(&ws, crate::is_markdown_file, WALK_MAX_FILES, WALK_MAX_DEPTH).unwrap();
        let paths: Vec<PathBuf> = files.into_iter().map(|(path, _)| path).collect();
        assert_eq!(paths, [ws.join("note.md")]);
        // Nor does an update to the index take what the walk leaves out.
        let vault = crate::vault::Vault::build(&ws).unwrap();
        assert!(vault.admits(Path::new("note.md")));
        assert!(!vault.admits(&Path::new("out.").join("secret.md")));

        std::fs::remove_dir_all(resolved.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_root_named_like_a_skipped_directory_is_still_walked() {
        // The skip list is for folders inside a workspace; a workspace that is
        // itself called `target` or `node_modules` must index its files.
        let parent = std::env::temp_dir().join(format!(
            "glyph_walk_root_name_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let root = parent.join("target");
        std::fs::create_dir_all(root.join("node_modules")).unwrap();
        std::fs::write(root.join("note.md"), "body").unwrap();
        std::fs::write(root.join("node_modules").join("dep.md"), "body").unwrap();

        let (files, _) = collect_files(
            &root,
            crate::is_markdown_file,
            WALK_MAX_FILES,
            WALK_MAX_DEPTH,
        )
        .unwrap();
        let seen: Vec<String> = files
            .iter()
            .map(|(path, _)| path.file_name().unwrap().to_string_lossy().to_string())
            .collect();
        assert_eq!(seen, vec!["note.md"]);

        let _ = std::fs::remove_dir_all(&parent);
    }

    #[test]
    fn scan_status_camel_case_keys() {
        let json = serde_json::to_string(&ScanStatus::file_limit(10)).unwrap();
        assert!(json.contains("\"truncated\":true"));
        assert!(json.contains("\"reason\":\"fileLimit\""));
        assert!(json.contains("\"limit\":10"));

        let json = serde_json::to_string(&ScanStatus::complete()).unwrap();
        assert!(json.contains("\"truncated\":false"));
        assert!(json.contains("\"reason\":null"));
    }
}
