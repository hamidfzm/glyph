//! The [`Vault`] itself: building the note set from a workspace root and
//! keeping it current as files change.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::ffi::OsString;
use std::path::{Path, PathBuf};

use super::canvas::{self, Canvas};
use super::graph::{self, Graph, MAX_UNRESOLVED_LINKS};
use super::note::{self, Note, MAX_LINKS_PER_NOTE};
use super::resolve::{compare_paths, Resolver};
use crate::commands::walk::{
    collect_files, ScanStatus, Stamp, SCAN_MAX_FILE_BYTES, WALK_MAX_DEPTH, WALK_MAX_FILES,
    WALK_SKIP_DIRS,
};
use crate::grants::win32_rewrites;

/// Markdown and canvas files both belong to the index; everything else is an
/// attachment the index only ever points at.
fn is_indexable(path: &Path) -> bool {
    crate::is_markdown_file(path) || crate::is_canvas_file(path)
}

/// The names `dir` lists, as it spells them, which is not what opening a path
/// tells where the filesystem ignores case.
pub(super) fn names_in(dir: &Path) -> HashSet<OsString> {
    let entries = std::fs::read_dir(dir).into_iter().flatten();
    entries.flatten().map(|entry| entry.file_name()).collect()
}

/// What each folder lists, read once per update. Where the filesystem ignores
/// case, a note or folder renamed to its own name in other letters still opens
/// under the old one, so only the folders above a path say how it is spelled.
#[derive(Default)]
struct Listings(HashMap<PathBuf, HashSet<OsString>>);

impl Listings {
    /// Whether every name in `relative` is one its folder lists, from `root` down.
    fn list(&mut self, root: &Path, relative: &Path) -> bool {
        let mut dir = root.to_path_buf();
        relative.components().all(|part| {
            let names = self.0.entry(dir.clone());
            let listed = names
                .or_insert_with(|| names_in(&dir))
                .contains(part.as_os_str());
            dir.push(part);
            listed
        })
    }
}

#[derive(Debug)]
pub struct Vault {
    pub(super) root: PathBuf,
    /// The root as the filesystem reports it. Watcher events arrive resolved
    /// (a verbatim `\\?\C:\…` prefix on Windows, symlinks followed on macOS),
    /// so without this an incremental update would match nothing.
    canonical_root: PathBuf,
    /// Sorted by path, which is how a note is found.
    pub(super) notes: Vec<Note>,
    pub(super) canvases: HashMap<String, Canvas>,
    pub(super) resolver: Resolver,
    pub(super) graph: Graph,
    /// Every frontmatter field name in the workspace, derived with the graph
    /// so the palette does not recompute it per keystroke.
    pub(super) field_names: BTreeSet<String>,
    pub(super) walk_status: ScanStatus,
    /// Modified time and size of every file the last walk saw, less those an
    /// incremental update has read since, so a sync re-reads only what changed.
    stamps: HashMap<String, Stamp>,
    /// Set when an update was turned away at the file cap.
    refused_at_cap: bool,
    /// Set when a note holds more links than the index keeps.
    links_capped: bool,
    max_files: usize,
    max_depth: usize,
}

impl Vault {
    /// Index every markdown and canvas file under `root`, within the shared
    /// walk caps.
    pub fn build(root: &Path) -> Result<Self, String> {
        Self::build_capped(root, WALK_MAX_FILES, WALK_MAX_DEPTH)
    }

    /// Body of [`Vault::build`] with the caps as parameters, so the truncation
    /// branches are testable without creating `WALK_MAX_FILES` real files.
    pub fn build_capped(root: &Path, max_files: usize, max_depth: usize) -> Result<Self, String> {
        let (files, status) = collect_files(root, is_indexable, max_files, max_depth)?;
        let paths: Vec<PathBuf> = files.iter().map(|(path, _)| path.clone()).collect();
        let stamps = files
            .into_iter()
            .map(|(path, stamp)| (path.to_string_lossy().to_string(), stamp))
            .collect();
        let mut notes = Vec::with_capacity(paths.len());
        let mut canvases = HashMap::new();
        for (note, canvas) in index_files(&paths) {
            if let Some(canvas) = canvas {
                canvases.insert(note.path.clone(), canvas);
            }
            notes.push(note);
        }

        let mut vault = Vault {
            canonical_root: std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf()),
            root: root.to_path_buf(),
            notes,
            canvases,
            resolver: Resolver::default(),
            graph: Graph::default(),
            field_names: BTreeSet::new(),
            walk_status: status,
            stamps,
            refused_at_cap: false,
            links_capped: false,
            max_files,
            max_depth,
        };
        vault.notes.sort_by(|a, b| compare_paths(&a.path, &b.path));
        vault.rebuild_derived();
        Ok(vault)
    }

    /// Re-index only the paths that changed. Files that vanished are dropped,
    /// new ones are inserted; no other file is read.
    pub fn apply_changes(&mut self, paths: &[PathBuf]) {
        let mut listings = Listings::default();
        let paths = self.with_folder_contents(paths, &mut listings);
        let mut seen = HashSet::new();
        let mut removed = HashSet::new();
        let mut added = Vec::new();
        let mut touched = false;
        for path in &paths {
            let Some((path, relative)) = self.inside_root(path) else {
                continue;
            };
            let existing = self.id_of(&path.to_string_lossy());
            let key = match existing {
                Some(index) => self.notes[index].path.clone(),
                None => path.to_string_lossy().to_string(),
            };
            if !seen.insert(key.clone()) {
                continue;
            }

            let there = self.walkable(&path, &relative) && listings.list(&self.root, &relative);
            let content = there.then(|| std::fs::read_to_string(&path));
            let Some(Ok(content)) = content else {
                // A path the walker would have skipped, a deletion, a spelling
                // the file no longer has, or a file that went away mid-update:
                // none of them belong in the index.
                if let Some(index) = existing {
                    removed.insert(index);
                    self.canvases.remove(&key);
                    touched = true;
                }
                continue;
            };

            let (note, canvas) = index_file(&key, &content);
            match canvas {
                Some(canvas) => {
                    self.canvases.insert(key.clone(), canvas);
                }
                None => {
                    self.canvases.remove(&key);
                }
            }
            match existing {
                Some(index) => self.notes[index] = note,
                None => {
                    // Growing past the cap the walk enforces would leave the
                    // index reporting a complete scan it no longer has.
                    if self.notes.len() - removed.len() + added.len() >= self.max_files {
                        self.refused_at_cap = true;
                        continue;
                    }
                    added.push(note);
                }
            }
            touched = true;
        }

        // Splicing notes one at a time is quadratic over a large batch; one
        // pass for the removals and one sort for the insertions are not.
        if !removed.is_empty() {
            let mut index = 0;
            self.notes.retain(|_| {
                let keep = !removed.contains(&index);
                index += 1;
                keep
            });
        }
        if !added.is_empty() {
            self.notes.extend(added);
            self.notes.sort_by(|a, b| compare_paths(&a.path, &b.path));
        }
        if touched {
            self.rebuild_derived();
        }
        // What the index holds at these paths is no longer what the last walk
        // saw, so a matching stamp must not spare the next sync the read.
        for key in &seen {
            self.stamps.remove(key);
        }
    }

    /// `paths` plus what a folder among them stands for: the files under one
    /// that exists, and the notes still indexed under one that is gone or no
    /// longer spelled that way. A folder rename reaches the index as the
    /// folder's two paths alone.
    fn with_folder_contents(&self, paths: &[PathBuf], listings: &mut Listings) -> Vec<PathBuf> {
        let mut expanded = paths.to_vec();
        for path in paths {
            let Some((spelled, relative)) = self.inside_root(path) else {
                continue;
            };
            // Opening is not enough: a folder still opens under a spelling it
            // no longer has, and Windows opens another under one it rewrites.
            let there = !win32_rewrites(&relative)
                && listings.list(&self.root, &relative)
                && spelled.exists();
            if there && spelled.is_dir() {
                // A folder already holding indexed notes reports its changes file
                // by file; only a newly arrived one needs walking.
                let known = self
                    .notes
                    .iter()
                    .any(|note| Path::new(&note.path).starts_with(&spelled));
                if known {
                    continue;
                }
                let walked = collect_files(&spelled, is_indexable, self.max_files, self.max_depth)
                    .map(|(files, _)| files)
                    .unwrap_or_default();
                expanded.extend(walked.into_iter().map(|(file, _)| file));
            } else if !there && self.id_of(&spelled.to_string_lossy()).is_none() {
                expanded.extend(
                    self.notes
                        .iter()
                        .map(|note| PathBuf::from(&note.path))
                        .filter(|note| note.starts_with(&spelled)),
                );
            }
        }
        expanded
    }

    /// Catch up with the disk where no event said what changed: walk again,
    /// and re-read only the files the index and the walk disagree on, or that
    /// carry a new modified time or size. The fresh walk's status replaces the
    /// stored one, cap refusals included, because it has just looked.
    pub fn sync(&mut self) -> Result<(), String> {
        let (files, status) =
            collect_files(&self.root, is_indexable, self.max_files, self.max_depth)?;
        let walked: HashMap<String, Stamp> = files
            .into_iter()
            .map(|(path, stamp)| (path.to_string_lossy().to_string(), stamp))
            .collect();
        // Removals first, so a file that took a deleted one's place under the
        // cap is not turned away. Each indexed note the walk did not reach is
        // looked up on disk: one a capped walk stopped short of is still there.
        let mut changed: Vec<PathBuf> = self
            .notes
            .iter()
            .filter(|note| !walked.contains_key(&note.path))
            .map(|note| PathBuf::from(&note.path))
            .collect();
        // A stamp inside the filesystem's clock resolution cannot tell two
        // saves apart, so a file written in the last two seconds is re-read.
        let recent = std::time::SystemTime::now()
            .checked_sub(std::time::Duration::from_secs(2))
            .unwrap_or(std::time::UNIX_EPOCH);
        // A file the index lacks is read whatever its stamp says, so one
        // refused at the cap is tried again.
        let indexed: HashSet<&str> = self.notes.iter().map(|note| note.path.as_str()).collect();
        changed.extend(
            walked
                .iter()
                .filter(|(path, stamp)| {
                    !indexed.contains(path.as_str())
                        || self.stamps.get(*path) != Some(*stamp)
                        || stamp.written_after(recent)
                })
                .map(|(path, _)| PathBuf::from(path)),
        );
        if !changed.is_empty() {
            self.apply_changes(&changed);
        }
        // Stamps come from the walk alone, so two walks compare like with like:
        // on Windows a directory listing and a file's own metadata can differ.
        self.stamps = walked;
        self.walk_status = status;
        self.refused_at_cap = false;
        Ok(())
    }

    /// `path` respelled the way the index spells it, or `None` when it lies
    /// outside the root. Watcher events arrive against the canonical root, and
    /// two spellings of one file must not index twice.
    pub(crate) fn inside_root(&self, path: &Path) -> Option<(PathBuf, PathBuf)> {
        let relative = path
            .strip_prefix(&self.root)
            .or_else(|_| path.strip_prefix(&self.canonical_root))
            .ok()?;
        let relative: PathBuf = relative.components().collect();
        Some((self.root.join(&relative), relative))
    }

    /// The walk's gates on a file's name and place alone. Nothing is looked
    /// up, so it answers for a path that does not exist yet.
    pub(crate) fn admits(&self, relative: &Path) -> bool {
        let too_deep = relative.components().count() > self.max_depth;
        if !is_indexable(relative) || too_deep || win32_rewrites(relative) {
            return false;
        }
        for component in relative.components() {
            let name = component.as_os_str().to_string_lossy();
            if name.starts_with('.') || WALK_SKIP_DIRS.contains(&name.as_ref()) {
                return false;
            }
        }
        true
    }

    /// Whether the walk would have visited `path`. `apply_changes` reads files
    /// the walk never offered it, so the same gates have to hold here: those
    /// of [`Vault::admits`], nothing reached through a link, and no file past
    /// the size cap.
    fn walkable(&self, path: &Path, relative: &Path) -> bool {
        if !self.admits(relative) {
            return false;
        }
        // `symlink_metadata` reports the link itself, so `is_file` already
        // refuses a symlinked note the way the walk does.
        let Ok(meta) = std::fs::symlink_metadata(path) else {
            return false;
        };
        if !meta.is_file() || meta.len() > SCAN_MAX_FILE_BYTES {
            return false;
        }
        // A link further up the path is invisible to that check, and changes
        // are reported for files behind one. The walk never descends into a
        // linked folder, wherever it leads.
        let folders_are_real = path
            .ancestors()
            .skip(1)
            .take_while(|folder| *folder != self.root)
            .all(|folder| std::fs::symlink_metadata(folder).is_ok_and(|meta| meta.is_dir()));
        if !folders_are_real {
            return false;
        }
        // The root is the one link the walk does follow, so where the path
        // lands is still held to the workspace the index was built over.
        std::fs::canonicalize(path).is_ok_and(|resolved| resolved.starts_with(&self.canonical_root))
    }

    /// The notes moving `from` brings into the index, each as the path it
    /// `lands` on and the aliases it declares: files the index does not hold yet
    /// that pass the walk's gates there, as many as the file cap has room for
    /// beside the `staying` notes.
    pub(super) fn arriving(
        &self,
        from: &Path,
        staying: usize,
        lands: impl Fn(&str) -> String,
    ) -> Vec<(String, Vec<String>)> {
        // A link is never indexed, and what is named through one, or through
        // `..`, may be indexed already under the path it really has.
        let is_its_own_path = std::fs::canonicalize(from)
            .ok()
            .and_then(|resolved| self.inside_root(&resolved))
            .is_some_and(|(spelled, _)| spelled == from);
        if !is_its_own_path {
            return Vec::new();
        }
        let files = if from.is_dir() {
            collect_files(from, is_indexable, self.max_files, self.max_depth)
                .map(|(files, _)| files.into_iter().map(|(file, _)| file).collect())
                .unwrap_or_default()
        } else {
            vec![from.to_path_buf()]
        };
        files
            .into_iter()
            .filter(|file| self.id_of(&file.to_string_lossy()).is_none())
            .filter_map(|file| {
                let landed = lands(&file.to_string_lossy());
                let (_, relative) = self.inside_root(Path::new(&landed))?;
                if !self.walkable(&file, &relative) {
                    return None;
                }
                let content = std::fs::read_to_string(&file).ok()?;
                let (note, _) = index_file(&landed, &content);
                Some((landed, note.aliases))
            })
            .take(self.max_files.saturating_sub(staying))
            .collect()
    }

    /// Rebuild the resolver and the derived views from the notes already in
    /// memory. Linear in links, and the only work an incremental update repeats.
    fn rebuild_derived(&mut self) {
        let paths: Vec<String> = self.notes.iter().map(|note| note.path.clone()).collect();
        let aliases: Vec<Vec<String>> = self.notes.iter().map(|n| n.aliases.clone()).collect();
        self.resolver = Resolver::build(&paths, &aliases);
        self.graph = graph::build(&self.notes, &self.resolver);
        self.links_capped = self.notes.iter().any(|note| note.links_truncated);
        self.field_names = self
            .notes
            .iter()
            .flat_map(|note| note.fields.keys().cloned())
            .collect();
    }

    /// What the walk reported, unless a later file was turned away at the cap.
    /// That stays reported until the next walk, a rebuild or a sync, because
    /// the index cannot know whether a later deletion made room for the file
    /// it refused. A complete walk still reports an index cut short by the
    /// link caps: the files are all there, but not every link in them.
    pub(crate) fn status(&self) -> ScanStatus {
        if self.refused_at_cap {
            return ScanStatus::file_limit(self.max_files);
        }
        if self.walk_status.truncated {
            return self.walk_status.clone();
        }
        if self.links_capped {
            return ScanStatus::link_limit(MAX_LINKS_PER_NOTE);
        }
        if self.graph.unresolved_truncated {
            return ScanStatus::unresolved_limit(MAX_UNRESOLVED_LINKS);
        }
        self.walk_status.clone()
    }

    /// The note at `path`, spelled the way the index spells it.
    pub(super) fn id_of(&self, path: &str) -> Option<usize> {
        self.notes
            .binary_search_by(|note| compare_paths(&note.path, path))
            .ok()
    }
}

/// micromark drops one leading BOM, so the index drops one here, for every file
/// kind, before any parser runs; a second BOM is text to both.
pub(crate) fn strip_bom(content: &str) -> &str {
    content.strip_prefix('\u{feff}').unwrap_or(content)
}

fn index_file(path: &str, content: &str) -> (Note, Option<Canvas>) {
    let content = strip_bom(content);
    if crate::is_canvas_file(Path::new(path)) {
        let (note, canvas) = canvas::extract_canvas(path, content);
        return (note, Some(canvas));
    }
    (note::extract_note(path, content), None)
}

/// Read and index `paths` across the available cores. Reading is most of a
/// build, every file being an open, a read and a close, and each file stands
/// alone until resolution. Unreadable and non-UTF-8 files are skipped.
fn index_files(paths: &[PathBuf]) -> Vec<(Note, Option<Canvas>)> {
    let workers = std::thread::available_parallelism()
        .map_or(1, |cores| cores.get())
        .min(paths.len())
        .max(1);
    let chunk = paths.len().div_ceil(workers).max(1);
    std::thread::scope(|scope| {
        let handles: Vec<_> = paths
            .chunks(chunk)
            .map(|chunk| {
                scope.spawn(move || {
                    chunk
                        .iter()
                        .filter_map(|path| read_and_index(path))
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        // A worker's panic is re-raised here, as it would have been had the
        // file been indexed on this thread.
        handles
            .into_iter()
            .flat_map(|handle| {
                handle
                    .join()
                    .unwrap_or_else(|panic| std::panic::resume_unwind(panic))
            })
            .collect()
    })
}

fn read_and_index(path: &Path) -> Option<(Note, Option<Canvas>)> {
    let content = std::fs::read_to_string(path).ok()?;
    Some(index_file(&path.to_string_lossy(), &content))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::test_support::unique_tmp;

    #[test]
    fn a_path_is_listed_only_when_every_folder_above_it_spells_its_name() {
        let root = unique_tmp("listings");
        std::fs::create_dir(root.join("notes")).unwrap();
        std::fs::write(root.join("notes").join("Cooking.md"), "").unwrap();
        let mut listings = Listings::default();

        assert!(listings.list(&root, Path::new("notes/Cooking.md")));
        // Both open where the filesystem ignores case, and neither is listed.
        assert!(!listings.list(&root, Path::new("Notes/Cooking.md")));
        assert!(!listings.list(&root, Path::new("notes/cooking.md")));
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_leading_bom_is_dropped_before_any_parser_sees_the_note() {
        let (note, _) = index_file("/w/a.md", "\u{feff}#first and [[Other]]\n");
        assert_eq!(note.tags, vec!["first"]);
        assert_eq!(note.links[0].snippet, "#first and [[Other]]");

        let (note, _) = index_file("/w/b.md", "\u{feff}---\ntitle: T\n---\n");
        assert_eq!(note.title.as_deref(), Some("T"));
    }

    #[test]
    fn only_one_bom_is_dropped() {
        let (note, _) = index_file("/w/a.md", "\u{feff}\u{feff}---\ntitle: T\n---\n");
        assert!(note.title.is_none());
    }

    #[test]
    fn a_canvas_saved_with_a_bom_keeps_its_cards() {
        let board = r#"{"nodes":[{"id":"a","type":"file","file":"Notes/A.md","x":0,"y":0,"width":1,"height":1}]}"#;
        let (note, canvas) = index_file("/w/Board.canvas", &format!("\u{feff}{board}"));
        assert_eq!(canvas.unwrap().nodes.len(), 1);
        assert_eq!(note.links.len(), 1);
    }
}
