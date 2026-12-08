//! Moving a note or folder without breaking what points at it. Every link is
//! resolved twice, against the workspace before the move and after it, and
//! only a link whose answer would change is rewritten, so a same-named note
//! elsewhere or a mention in code is never touched. One that no rewrite can
//! keep is left as written and reported.

use std::ffi::{OsStr, OsString};
use std::fs;
use std::ops::Range;
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::canvas::file_values;
use super::frontmatter::split_frontmatter;
use super::index::{names_in, strip_bom};
use super::md_links::written_destination;
use super::note::{scan, Note};
use super::resolve::{compare_paths, stem_of, Resolver};
use super::store::{apply_changes, with_synced_vault, VaultStore};
use super::Vault;
use crate::grants::{names_git_dir, GrantRegistry};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Relink {
    pub new_path: String,
    /// Files whose links change, each spelled where it lives when the call
    /// returns: before the move for a dry run, after it otherwise.
    pub files: Vec<RelinkedFile>,
    /// Files with links the move breaks and no rewrite can keep, spelled the
    /// same way. A file with links of both kinds is in both lists.
    pub stranded: Vec<RelinkedFile>,
    /// The write that stopped the rewrite; the files listed stay written.
    pub failed: Option<RelinkFailure>,
}

impl Relink {
    pub fn unmoved(path: String) -> Self {
        Relink {
            new_path: path,
            files: Vec::new(),
            stranded: Vec::new(),
            failed: None,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelinkedFile {
    pub path: String,
    pub links: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelinkFailure {
    pub path: String,
    pub error: String,
}

/// What a move does to the files that link.
#[derive(Default)]
struct Plan {
    rewrites: Vec<Rewrite>,
    stranded: Vec<StrandedFile>,
}

struct StrandedFile {
    path: String,
    moved_to: String,
    links: usize,
}

struct Rewrite {
    path: String,
    moved_to: String,
    content: String,
    links: usize,
    /// The file as the plan read it.
    original: String,
}

/// Move `from` to `to`, rewriting the links the move would break and reporting
/// those no rewrite can keep; a rename is a move within one folder. A dry run
/// reads and reports, and writes nothing.
pub fn relocate(
    root: &str,
    from: &Path,
    to: &Path,
    dry_run: bool,
    grants: &GrantRegistry,
    store: &VaultStore,
) -> Result<Relink, String> {
    let (files, stranded, failed) = with_synced_vault(root, grants, store, |vault| {
        let Plan { rewrites, stranded } = plan(vault, from, to)?;
        let stranded = stranded
            .into_iter()
            .map(|file| RelinkedFile {
                path: if dry_run { file.path } else { file.moved_to },
                links: file.links,
            })
            .collect();
        if dry_run {
            let files = rewrites
                .into_iter()
                .map(|rewrite| RelinkedFile {
                    path: rewrite.path,
                    links: rewrite.links,
                })
                .collect();
            return Ok((files, stranded, None));
        }

        // Renamed first: the destination is only final once it exists, and a
        // rename that fails leaves every file untouched.
        fs::rename(from, to).map_err(|e| format!("Failed to move: {e}"))?;
        let (files, failed) = write_rewrites(grants, rewrites);
        Ok((files, stranded, failed))
    })?;

    if !dry_run {
        let mut changed = vec![from.to_path_buf(), to.to_path_buf()];
        changed.extend(files.iter().map(|file| PathBuf::from(&file.path)));
        apply_changes(store, root, &changed);
    }
    Ok(Relink {
        new_path: to.to_string_lossy().to_string(),
        files,
        stranded,
        failed,
    })
}

/// Whether `to` is the entry at `from` under another spelling: where the
/// filesystem ignores case, the same name in other letters reaches the entry
/// itself, so a rename there is a rename in place with nothing in its way.
pub(crate) fn respelled(from: &Path, to: &Path) -> bool {
    let (Some(old), Some(new)) = (from.file_name(), to.file_name()) else {
        return false;
    };
    let Some(dir) = to.parent() else {
        return false;
    };
    if from.parent() != Some(dir) || old == new {
        return false;
    }
    // That both paths open one file does not make them one entry: a link to
    // another entry and a second hard link open it too, and a rename onto
    // either replaces it. So the folder has to list `from`, and nothing else,
    // in the letters of `to`.
    let names = names_in(dir);
    let in_those_letters: Vec<&OsString> = names
        .iter()
        .filter(|name| same_letters(name, new))
        .collect();
    in_those_letters == [old] && same_file::is_same_file(from, to).unwrap_or(false)
}

fn plan(vault: &Vault, from: &Path, to: &Path) -> Result<Plan, String> {
    let (Some((from, from_rel)), Some((to, to_rel))) =
        (vault.inside_root(from), vault.inside_root(to))
    else {
        return Err("Refusing to move outside the workspace".to_string());
    };
    // The commands refuse both ends before planning; held here as well so no
    // caller of `relocate` lands an entry in `.git`, which the lexical check
    // above would let through.
    if names_git_dir(&from_rel) || names_git_dir(&to_rel) {
        return Err("Refusing to move into or out of the workspace's .git directory".to_string());
    }
    let relinker = Relinker::new(vault, Move { from, to });
    let mut plan = Plan::default();
    for note in &vault.notes {
        if !relinker.affects(note) {
            continue;
        }
        let raw = fs::read_to_string(&note.path)
            .map_err(|e| format!("Failed to read {}: {e}", note.path))?;
        let body = strip_bom(&raw);
        let FileLinks { edits, stranded } = relinker.links_of(&note.path, body);
        let moved_to = relinker.moved.apply(&note.path);
        if stranded > 0 {
            plan.stranded.push(StrandedFile {
                path: note.path.clone(),
                moved_to: moved_to.clone(),
                links: stranded,
            });
        }
        if edits.is_empty() {
            continue;
        }
        plan.rewrites.push(Rewrite {
            path: note.path.clone(),
            moved_to,
            links: edits.len(),
            content: format!("{}{}", &raw[..raw.len() - body.len()], splice(body, edits)),
            original: raw,
        });
    }
    Ok(plan)
}

/// Writes the rewrites in order and stops at the first that fails, so the files
/// already written stay written and the failure names the one that was not.
fn write_rewrites(
    grants: &GrantRegistry,
    rewrites: Vec<Rewrite>,
) -> (Vec<RelinkedFile>, Option<RelinkFailure>) {
    let mut files = Vec::new();
    for rewrite in rewrites {
        if let Err(error) = write_rewrite(grants, &rewrite) {
            let failure = RelinkFailure {
                path: rewrite.moved_to,
                error,
            };
            return (files, Some(failure));
        }
        files.push(RelinkedFile {
            path: rewrite.moved_to,
            links: rewrite.links,
        });
    }
    (files, None)
}

fn write_rewrite(grants: &GrantRegistry, rewrite: &Rewrite) -> Result<(), String> {
    let path = grants.ensure_writable(&rewrite.moved_to)?;
    match write_unchanged(&path, &rewrite.original, &rewrite.content) {
        Ok(true) => Ok(()),
        Ok(false) => Err("changed on disk while its links were being updated".to_string()),
        Err(e) => Err(e.to_string()),
    }
}

/// Write `content` over `path` only while it still holds `original`, and say
/// whether it did. A file that changed since an edit was worked out keeps its
/// new content: the edit would put back what an editor or a sync pull just
/// replaced.
pub(crate) fn write_unchanged(path: &Path, original: &str, content: &str) -> std::io::Result<bool> {
    if fs::read_to_string(path)? != original {
        return Ok(false);
    }
    fs::write(path, content).map(|()| true)
}

struct Move {
    from: PathBuf,
    to: PathBuf,
}

impl Move {
    /// `path` once the move is done, spelled the way the index spells it.
    fn apply(&self, path: &str) -> String {
        let mut rest = Path::new(path).components();
        let inside = self.from.components().all(|part| {
            rest.next()
                .is_some_and(|own| same_name(own.as_os_str(), part.as_os_str()))
        });
        if !inside {
            return path.to_string();
        }
        let rest = rest.as_path();
        if rest.as_os_str().is_empty() {
            return self.to.to_string_lossy().to_string();
        }
        self.to.join(rest).to_string_lossy().to_string()
    }
}

/// Whether two names differ in case at most.
fn same_letters(a: &OsStr, b: &OsStr) -> bool {
    a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
}

/// Windows and macOS ignore case in file names by default, so a link can spell a
/// folder or note differently from the disk and still reach it.
#[cfg(any(windows, target_os = "macos"))]
fn same_name(a: &OsStr, b: &OsStr) -> bool {
    same_letters(a, b)
}

#[cfg(not(any(windows, target_os = "macos")))]
fn same_name(a: &OsStr, b: &OsStr) -> bool {
    a == b
}

/// What a move does to one link.
enum Outcome {
    /// It reaches what it reached before, or reached nothing.
    Kept,
    /// Written this way, it follows what it reached.
    Rewritten(String),
    /// Nothing it could say reaches what it reached.
    Stranded,
}

impl Outcome {
    /// For a link the move affects, given the text that would keep it.
    fn rewritten_to(text: Option<String>) -> Self {
        text.map_or(Outcome::Stranded, Outcome::Rewritten)
    }

    fn map(self, change: impl FnOnce(String) -> String) -> Self {
        match self {
            Outcome::Rewritten(text) => Outcome::Rewritten(change(text)),
            other => other,
        }
    }

    fn is_kept(&self) -> bool {
        matches!(self, Outcome::Kept)
    }
}

/// What a move does to the links of one file.
#[derive(Default)]
struct FileLinks {
    edits: Vec<(Range<usize>, String)>,
    stranded: usize,
}

impl FileLinks {
    fn add(&mut self, span: Range<usize>, outcome: Outcome) {
        match outcome {
            Outcome::Kept => {}
            Outcome::Rewritten(text) => self.edits.push((span, text)),
            Outcome::Stranded => self.stranded += 1,
        }
    }
}

struct Relinker<'a> {
    vault: &'a Vault,
    moved: Move,
    /// The resolver the index builds once the move is done.
    after: Resolver,
}

impl<'a> Relinker<'a> {
    fn new(vault: &'a Vault, moved: Move) -> Self {
        let stays_indexed = |path: &str| {
            vault
                .inside_root(Path::new(path))
                .is_some_and(|(_, relative)| vault.admits(&relative))
        };
        let mut entries: Vec<(String, Vec<String>)> = vault
            .notes
            .iter()
            .map(|note| (moved.apply(&note.path), note.aliases.clone()))
            // A note moved to a type or place the index skips drops out of it,
            // and no wikilink reaches it there.
            .filter(|(path, _)| stays_indexed(path))
            .collect();
        let arriving = vault.arriving(&moved.from, entries.len(), |path| moved.apply(path));
        entries.extend(arriving);
        // Path order decides a same-directory tie, so it has to match the index's.
        entries.sort_by(|a, b| compare_paths(&a.0, &b.0));
        let (paths, aliases): (Vec<String>, Vec<Vec<String>>) = entries.into_iter().unzip();
        Relinker {
            vault,
            moved,
            after: Resolver::build(&paths, &aliases),
        }
    }

    fn is_canvas(&self, path: &str) -> bool {
        self.vault.canvases.contains_key(path)
    }

    fn affects(&self, note: &Note) -> bool {
        // The index holds only the first links of a note past the cap, so the
        // one that moved may be among those it dropped; the rewrite scan below
        // reads the whole note and settles it.
        if note.links_truncated {
            return true;
        }
        // A canvas card's `file` is relative to its board, as the renderer reads it.
        let links = note.links.iter().any(|link| {
            let outcome = if self.is_canvas(&note.path) {
                self.destination(&note.path, &link.target)
            } else {
                self.wikilink(&note.path, &link.target)
            };
            !outcome.is_kept()
        });
        links
            || note
                .file_links
                .iter()
                .any(|dest| !self.destination(&note.path, dest).is_kept())
    }

    fn links_of(&self, source: &str, content: &str) -> FileLinks {
        let mut links = FileLinks::default();
        if self.is_canvas(source) {
            for (file, span) in file_values(content) {
                let outcome = self.destination(source, &file);
                links.add(span, outcome.map(|file| json_text(&file)));
            }
            return links;
        }

        let (_, body_start) = split_frontmatter(content);
        let found = scan(content, body_start, usize::MAX);
        for (link, span) in found.links {
            links.add(span, self.wikilink(source, &link.target));
        }
        for (dest, span) in found.file_links {
            let bracketed = content[..span.start].ends_with('<');
            let whole = if bracketed {
                span.start - 1..span.end + 1
            } else {
                span
            };
            // A destination neither bare nor bracketed form can hold is stranded.
            let outcome = match self.destination(source, &dest) {
                Outcome::Rewritten(dest) => {
                    Outcome::rewritten_to(written_destination(&dest, bracketed))
                }
                unwritten => unwritten,
            };
            links.add(whole, outcome);
        }
        links
    }

    fn resolves_after(&self, target: &str, from: &str) -> Option<&str> {
        self.after
            .resolve(target, Some(from))
            .map(|id| self.after.path(id))
    }

    /// What becomes of a wikilink in `source`. The rewrite is its new target.
    fn wikilink(&self, source: &str, target: &str) -> Outcome {
        let before = &self.vault.resolver;
        let Some(reached) = before.resolve(target, Some(source)) else {
            return Outcome::Kept;
        };
        let expected = self.moved.apply(before.path(reached));
        let source_after = self.moved.apply(source);
        if self.resolves_after(target, &source_after) == Some(expected.as_str()) {
            return Outcome::Kept;
        }
        Outcome::rewritten_to(shortest_target(
            target,
            &expected,
            &source_after,
            &self.vault.root,
            &self.after,
        ))
    }

    /// What becomes of a link relative to `source` (a markdown link, or a
    /// canvas card's `file`). The rewrite is its new destination.
    fn destination(&self, source: &str, dest: &str) -> Outcome {
        let root = &self.vault.root;
        let (path, fragment) = dest.split_at(dest.find('#').unwrap_or(dest.len()));
        let Some(target) = resolve_relative(root, source, path) else {
            return Outcome::Kept;
        };
        let expected = self.moved.apply(&target.to_string_lossy());
        let source_after = self.moved.apply(source);
        let now = resolve_relative(root, &source_after, path);
        if now.is_some_and(|now| now.to_string_lossy() == expected) {
            return Outcome::Kept;
        }
        // Probed only for a link the move affects, and only inside the workspace.
        if !target.exists() {
            return Outcome::Kept;
        }
        let rewritten = relative_path(root, &source_after, &expected)
            // The renderer ends a destination at `#`, so such a name cannot be linked.
            .filter(|relative| !relative.contains('#'))
            .map(|relative| {
                let dot = if dest.starts_with("./") && !relative.starts_with("../") {
                    "./"
                } else {
                    ""
                };
                format!("{dot}{relative}{fragment}")
            });
        Outcome::rewritten_to(rewritten)
    }
}

/// `text` as it stands between the quotes of a JSON string.
fn json_text(text: &str) -> String {
    let quoted = serde_json::Value::from(text).to_string();
    quoted[1..quoted.len() - 1].to_string()
}

fn segments(root: &Path, path: &Path) -> Option<Vec<String>> {
    let relative = path.strip_prefix(root).ok()?;
    Some(
        relative
            .components()
            .map(|part| part.as_os_str().to_string_lossy().to_string())
            .collect(),
    )
}

/// `path` resolved against the folder of `from` as `normalizeRelativePath`
/// resolves it, or `None` once `..` climbs out of the workspace.
fn resolve_relative(root: &Path, from: &str, path: &str) -> Option<PathBuf> {
    let mut parts = segments(root, Path::new(from).parent()?)?;
    for segment in path.split(['/', '\\']) {
        match segment {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            name => parts.push(name.to_string()),
        }
    }
    let resolved = parts
        .iter()
        .fold(root.to_path_buf(), |path, part| path.join(part));
    // A segment such as `C:` replaces the whole path on Windows when joined.
    resolved.starts_with(root).then_some(resolved)
}

/// The forward-slashed path from the folder of `from` to `to`.
fn relative_path(root: &Path, from: &str, to: &str) -> Option<String> {
    let dir = segments(root, Path::new(from).parent()?)?;
    let target = segments(root, Path::new(to))?;
    let common = dir.iter().zip(&target).take_while(|(a, b)| a == b).count();
    let mut parts = vec!["..".to_string(); dir.len() - common];
    parts.extend_from_slice(&target[common..]);
    Some(parts.join("/"))
}

/// The shortest target that resolves to `to` from `from`: the name, then more
/// of the path, and fewer segments than the link was written with only when
/// nothing longer can be written. A `.md` the user typed stays.
fn shortest_target(
    written: &str,
    to: &str,
    from: &str,
    root: &Path,
    resolver: &Resolver,
) -> Option<String> {
    let mut parts = segments(root, Path::new(to))?;
    let name = parts.last_mut()?;
    let typed_md = written.to_ascii_lowercase().ends_with(".md");
    if !(typed_md && name.to_ascii_lowercase().ends_with(".md")) {
        *name = stem_of(name).to_string();
    }
    let written_depth = written.split(['/', '\\']).filter(|s| !s.is_empty()).count();
    // A note at the root shadowed by a same-named one beside the link has no
    // target that reaches it; that link is left as written, and reported,
    // rather than pointed at the wrong note.
    let least = written_depth.clamp(1, parts.len());
    (least..=parts.len())
        .chain((1..least).rev())
        .map(|depth| parts[parts.len() - depth..].join("/"))
        // Inside `[[...]]` these end the target, so such a name cannot be linked.
        .filter(|candidate| !candidate.contains(['#', '|', '[', ']']))
        .find(|candidate| {
            let reached = resolver.resolve(candidate, Some(from));
            reached.map(|id| resolver.path(id)) == Some(to)
        })
}

/// `content` with each range replaced. A range overlapping an earlier one is
/// dropped rather than corrupting both.
fn splice(content: &str, mut edits: Vec<(Range<usize>, String)>) -> String {
    edits.sort_by_key(|(span, _)| span.start);
    let mut out = String::with_capacity(content.len());
    let mut at = 0;
    for (span, text) in edits {
        if span.start < at {
            continue;
        }
        out.push_str(&content[at..span.start]);
        out.push_str(&text);
        at = span.end;
    }
    out.push_str(&content[at..]);
    out
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::*;
    use crate::commands::walk::SCAN_MAX_FILE_BYTES;
    use crate::vault::test_support::{in_vault, link_folder, relative, unique_tmp};

    /// A workspace holding `files`, named by forward-slashed relative paths.
    fn workspace(name: &str, files: &[(&str, &str)]) -> PathBuf {
        let root = unique_tmp(name);
        for (path, content) in files {
            let path = root.join(path);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, content).unwrap();
        }
        root
    }

    /// The rewrites alone, for the tests of what a move writes.
    fn plan(vault: &Vault, from: &Path, to: &Path) -> Result<Vec<Rewrite>, String> {
        super::plan(vault, from, to).map(|plan| plan.rewrites)
    }

    /// What moving `from` to `to` would write, by relative path.
    fn planned(root: &Path, from: &str, to: &str) -> BTreeMap<String, String> {
        planned_by(&Vault::build(root).unwrap(), root, from, to)
    }

    fn planned_by(vault: &Vault, root: &Path, from: &str, to: &str) -> BTreeMap<String, String> {
        let rewrites = plan(vault, &root.join(from), &root.join(to)).unwrap();
        fs::remove_dir_all(root).unwrap();
        rewrites
            .into_iter()
            .map(|rewrite| (relative(root, &rewrite.path), rewrite.content))
            .collect()
    }

    fn one(path: &str, content: &str) -> BTreeMap<String, String> {
        BTreeMap::from([(path.to_string(), content.to_string())])
    }

    #[test]
    fn a_rename_rewrites_every_wikilink_form_and_keeps_the_rest() {
        let root = workspace(
            "forms",
            &[
                ("Notes/Travel.md", "# Travel"),
                (
                    "Index.md",
                    "[[Travel]] [[Travel|shown]] [[Travel#Day 1]] ![[Travel]]\n[[ travel ]] [[Travel.md]] [[Notes/Travel]] [[Nowhere]]\n",
                ),
            ],
        );
        assert_eq!(
            planned(&root, "Notes/Travel.md", "Notes/Trip.md"),
            one(
                "Index.md",
                "[[Trip]] [[Trip|shown]] [[Trip#Day 1]] ![[Trip]]\n[[ Trip ]] [[Trip.md]] [[Notes/Trip]] [[Nowhere]]\n"
            )
        );
    }

    #[test]
    fn a_link_past_the_index_cap_still_follows_the_move() {
        // The index keeps only a note's first links, so the moved note may be
        // linked only among those it dropped; the note is read whole anyway.
        let filler: String = (0..crate::vault::note::MAX_LINKS_PER_NOTE)
            .map(|i| format!("[[Other{i}]]\n"))
            .collect();
        let root = workspace(
            "past_cap",
            &[
                ("Notes/Travel.md", "# Travel"),
                ("Index.md", &format!("{filler}[[Travel]]\n")),
            ],
        );
        assert_eq!(
            planned(&root, "Notes/Travel.md", "Notes/Trip.md"),
            one("Index.md", &format!("{filler}[[Trip]]\n"))
        );
    }

    #[test]
    fn a_same_named_note_elsewhere_keeps_its_links() {
        let root = workspace(
            "same_stem",
            &[
                ("Notes/Travel.md", ""),
                ("Notes/Day.md", "[[Travel]]"),
                ("Archive/Travel.md", "[[Travel]]"),
                ("Archive/Log.md", "[[Travel]]"),
                ("Other/Plan.md", "[[Travel]]"),
            ],
        );
        let rewrites = planned(&root, "Notes/Travel.md", "Notes/Trip.md");
        // Archive's links resolved to Archive's own copy and still do.
        assert_eq!(
            rewrites,
            BTreeMap::from([
                ("Notes/Day.md".to_string(), "[[Trip]]".to_string()),
                ("Other/Plan.md".to_string(), "[[Trip]]".to_string()),
            ])
        );
    }

    #[test]
    fn a_move_that_flips_the_tie_break_pins_the_links_it_would_steal() {
        let root = workspace(
            "tie_break",
            &[
                ("Notes/Travel.md", ""),
                ("Archive/Travel.md", ""),
                ("Archive/Log.md", "[[Travel]]"),
                ("Other/Plan.md", "[[Travel]]"),
            ],
        );
        assert_eq!(
            planned(&root, "Archive/Travel.md", "Other/Travel.md"),
            BTreeMap::from([
                ("Archive/Log.md".to_string(), "[[Other/Travel]]".to_string()),
                ("Other/Plan.md".to_string(), "[[Notes/Travel]]".to_string()),
            ])
        );
    }

    #[test]
    fn code_is_never_rewritten() {
        let root = workspace(
            "code",
            &[
                ("Travel.md", ""),
                (
                    "Index.md",
                    "```\n[[Travel]]\n```\n`[[Travel]]` `[t](Travel.md)` [[Travel]]\n",
                ),
            ],
        );
        assert_eq!(
            planned(&root, "Travel.md", "Trip.md"),
            one(
                "Index.md",
                "```\n[[Travel]]\n```\n`[[Travel]]` `[t](Travel.md)` [[Trip]]\n"
            )
        );
    }

    #[test]
    fn markdown_links_to_a_moved_note_are_recomputed() {
        let root = workspace(
            "markdown",
            &[
                ("Notes/Travel.md", ""),
                (
                    "Index.md",
                    "[t](Notes/Travel.md#Day) [u](<Notes/Travel.md>) [v](./Notes/Travel.md) [gone](Missing.md) [[Travel]]",
                ),
            ],
        );
        assert_eq!(
            planned(&root, "Notes/Travel.md", "My Trips/Travel.md"),
            one(
                "Index.md",
                "[t](<My Trips/Travel.md#Day>) [u](<My Trips/Travel.md>) [v](<./My Trips/Travel.md>) [gone](Missing.md) [[Travel]]"
            )
        );
    }

    /// `content`, a note linking to `Travel.md`, once that is renamed to `name`.
    fn relinked(test: &str, content: &str, name: &str) -> String {
        let root = workspace(test, &[("Travel.md", ""), ("Index.md", content)]);
        planned(&root, "Travel.md", name)
            .remove("Index.md")
            .unwrap_or_else(|| content.to_string())
    }

    #[test]
    fn a_name_a_bare_destination_cannot_hold_is_bracketed() {
        for name in [
            "Trip(.md",
            "a)b.md",
            "a(b)c.md",
            ")(.md",
            "My Trip.md",
            "Trip (2).md",
            "a\tb.md",
        ] {
            assert_eq!(
                relinked(
                    "bracketed",
                    "[t](Travel.md) [u](<Travel.md>) ![v]( ./Travel.md#Day 'x' )",
                    name
                ),
                format!("[t](<{name}>) [u](<{name}>) ![v]( <./{name}#Day> 'x' )"),
                "{name}"
            );
        }
    }

    #[test]
    fn a_name_brackets_cannot_hold_is_written_bare() {
        for name in ["a<b.md", "a>b.md", "a<b>c.md", ">a.md"] {
            assert_eq!(
                relinked(
                    "written_bare",
                    "[t](Travel.md) [u](<Travel.md>) ![v]( <./Travel.md#Day> 'x' )",
                    name
                ),
                format!("[t]({name}) [u]({name}) ![v]( ./{name}#Day 'x' )"),
                "{name}"
            );
        }
        assert_eq!(
            relinked(
                "written_bare",
                "[t](Travel.md) [u](<Travel.md>) [v](./Travel.md#Day)",
                "<a.md"
            ),
            "[t](./<a.md) [u](./<a.md) [v](./<a.md#Day)"
        );
        // So is a heading holding one, beside parentheses that close.
        assert_eq!(
            relinked(
                "written_bare",
                "[t](Travel.md#Vec<T>::new()) [u](Travel.md#a>b)",
                "Trip(2).md"
            ),
            "[t](Trip(2).md#Vec<T>::new()) [u](Trip(2).md#a>b)"
        );
    }

    #[test]
    fn a_name_no_destination_can_hold_leaves_those_links_alone() {
        for name in ["a <b", "a(>b", "<a)"] {
            assert_eq!(
                relinked(
                    "not_written",
                    "[t](Travel.md) [u](<Travel.md#Day>) [[Travel]]",
                    &format!("{name}.md")
                ),
                format!("[t](Travel.md) [u](<Travel.md#Day>) [[{name}]]")
            );
        }
        // A heading holding `>` rules out the brackets the space needs.
        assert_eq!(
            relinked(
                "not_written",
                "[t](Travel.md#a>b) [u](Travel.md)",
                "My Trip.md"
            ),
            "[t](Travel.md#a>b) [u](<My Trip.md>)"
        );
        assert_eq!(
            relinked(
                "not_written",
                "[t](Travel.md#a>b) [u](Travel.md)",
                "Trip.md"
            ),
            "[t](Trip.md#a>b) [u](Trip.md)"
        );
    }

    #[test]
    fn a_folder_a_bare_destination_cannot_hold_is_bracketed() {
        let root = workspace(
            "destination_folder",
            &[
                ("Notes/Travel.md", "[home](../Index.md)"),
                ("Index.md", "[t](Notes/Travel.md) [[Notes/Travel]]"),
                ("Other(/Day.md", "[t](../Notes/Travel.md)"),
            ],
        );
        assert_eq!(
            planned(&root, "Notes", "Other(/Notes"),
            BTreeMap::from([
                (
                    "Index.md".to_string(),
                    "[t](<Other(/Notes/Travel.md>) [[Notes/Travel]]".to_string()
                ),
                (
                    "Notes/Travel.md".to_string(),
                    "[home](../../Index.md)".to_string()
                ),
                (
                    "Other(/Day.md".to_string(),
                    "[t](Notes/Travel.md)".to_string()
                ),
            ])
        );
    }

    #[test]
    fn a_moved_note_keeps_its_own_relative_links() {
        let root = workspace(
            "outgoing",
            &[
                (
                    "Notes/Travel.md",
                    "![map](map.png) [home](../Index.md) [[Index]] [x](nope.md)",
                ),
                ("Notes/map.png", "png"),
                ("Index.md", ""),
            ],
        );
        assert_eq!(
            planned(&root, "Notes/Travel.md", "Archive/Deep/Travel.md"),
            one(
                "Notes/Travel.md",
                "![map](../../Notes/map.png) [home](../../Index.md) [[Index]] [x](nope.md)"
            )
        );
    }

    #[test]
    fn a_folder_rename_rewrites_links_to_everything_inside() {
        let root = workspace(
            "folder",
            &[
                ("Notes/Travel.md", "[c](Cooking.md) [[Cooking]]"),
                ("Notes/Cooking.md", ""),
                ("Notes/pic.png", "png"),
                (
                    "Index.md",
                    "[t](Notes/Travel.md) [[Notes/Cooking]] ![img](Notes/pic.png)",
                ),
            ],
        );
        // Links between notes inside the folder move with it and stay valid.
        assert_eq!(
            planned(&root, "Notes", "Recipes"),
            one(
                "Index.md",
                "[t](Recipes/Travel.md) [[Recipes/Cooking]] ![img](Recipes/pic.png)"
            )
        );
    }

    #[test]
    fn a_canvas_card_is_rewritten_in_place() {
        let board = "{\n\t\"nodes\": [\n\t\t{\"id\":\"a\",\"type\":\"file\",\"file\":\"Notes/Travel.md\",\"subpath\":\"#Day\",\"x\":0,\"y\":0,\"width\":1,\"height\":1},\n\t\t{\"id\":\"b\",\"type\":\"text\",\"text\":\"\\\"file\\\": \\\"Notes/Travel.md\\\"\",\"x\":0,\"y\":0,\"width\":1,\"height\":1},\n\t\t{\"id\":\"c\",\"type\":\"file\",\"file\":\"Notes/pic.png\",\"x\":0,\"y\":0,\"width\":1,\"height\":1}\n\t]\n}\n";
        let root = workspace(
            "canvas",
            &[
                ("Notes/Travel.md", ""),
                ("Notes/pic.png", "png"),
                ("Board.canvas", board),
            ],
        );
        let expected = board
            .replacen(
                "\"file\":\"Notes/Travel.md\"",
                "\"file\":\"Trips/Travel.md\"",
                1,
            )
            .replace("\"file\":\"Notes/pic.png\"", "\"file\":\"Trips/pic.png\"");
        assert_eq!(
            planned(&root, "Notes", "Trips"),
            one("Board.canvas", &expected)
        );
    }

    #[test]
    fn a_bom_and_crlf_line_endings_survive() {
        let root = workspace(
            "bom",
            &[
                ("Travel.md", ""),
                ("Index.md", "\u{feff}# Title\r\n[[Travel]]\r\nend\r\n"),
            ],
        );
        assert_eq!(
            planned(&root, "Travel.md", "Trip.md"),
            one("Index.md", "\u{feff}# Title\r\n[[Trip]]\r\nend\r\n")
        );
    }

    #[test]
    fn a_move_nothing_links_to_plans_nothing() {
        let root = workspace(
            "nothing",
            &[("Travel.md", "[[Nowhere]]"), ("Index.md", "text")],
        );
        assert!(planned(&root, "Travel.md", "Trip.md").is_empty());
    }

    #[test]
    fn a_link_no_target_can_reach_is_left_as_written() {
        let root = workspace(
            "shadowed",
            &[
                ("Notes/Travel.md", ""),
                ("Archive/Travel.md", ""),
                ("Notes/Day.md", "[[Archive/Travel]] and [[Travel]]"),
            ],
        );
        // At the root, `[[Travel]]` from Notes/ would reach Notes/Travel.md.
        assert!(planned(&root, "Archive/Travel.md", "Travel.md").is_empty());
    }

    #[test]
    fn a_file_edited_since_indexing_is_planned_from_disk() {
        let root = workspace("stale", &[("Travel.md", ""), ("Index.md", "[[Travel]]")]);
        let vault = Vault::build(&root).unwrap();
        fs::write(root.join("Index.md"), "no links now").unwrap();
        let rewrites = plan(&vault, &root.join("Travel.md"), &root.join("Trip.md")).unwrap();
        fs::remove_dir_all(&root).unwrap();
        assert!(rewrites.is_empty());
    }

    #[test]
    fn a_card_on_an_attachment_that_stays_put_is_untouched() {
        let board = r#"{"nodes":[{"id":"a","type":"file","file":"Other/pic.png","x":0,"y":0,"width":1,"height":1}]}"#;
        let root = workspace(
            "canvas_unmoved",
            &[
                ("Notes/Travel.md", ""),
                ("Other/pic.png", "png"),
                ("Board.canvas", board),
            ],
        );
        assert!(planned(&root, "Notes", "Trips").is_empty());
    }

    #[test]
    fn overlapping_edits_keep_the_first() {
        let edits = vec![(1..4, "X".to_string()), (2..3, "Y".to_string())];
        assert_eq!(splice("abcdef", edits), "aXef");
    }

    /// A board holding one file card per value.
    fn board(files: &[&str]) -> String {
        let cards: Vec<String> = files
            .iter()
            .enumerate()
            .map(|(i, file)| {
                format!(r#"{{"id":"{i}","type":"file","file":"{file}","x":0,"y":0,"width":1,"height":1}}"#)
            })
            .collect();
        format!(r#"{{"nodes":[{}]}}"#, cards.join(","))
    }

    #[test]
    fn a_card_is_relative_to_its_board_like_a_markdown_link() {
        // A board at the root whose card names the note bare.
        let root = workspace(
            "card_root",
            &[("Travel.md", ""), ("Board.canvas", &board(&["Travel.md"]))],
        );
        assert_eq!(
            planned(&root, "Travel.md", "Trips/Travel.md"),
            one("Board.canvas", &board(&["Trips/Travel.md"]))
        );

        // A board in a subfolder, beside its note.
        let root = workspace(
            "card_sub",
            &[
                ("Boards/Travel.md", ""),
                ("Boards/Board.canvas", &board(&["Travel.md"])),
            ],
        );
        assert_eq!(
            planned(&root, "Boards/Travel.md", "Boards/Trip.md"),
            one("Boards/Board.canvas", &board(&["Trip.md"]))
        );

        // The board itself moving away from its cards.
        let root = workspace(
            "card_board",
            &[
                ("Notes/Travel.md", ""),
                ("Board.canvas", &board(&["Notes/Travel.md"])),
            ],
        );
        assert_eq!(
            planned(&root, "Board.canvas", "Boards/Board.canvas"),
            one("Board.canvas", &board(&["../Notes/Travel.md"]))
        );
    }

    #[test]
    fn a_card_holds_a_name_a_markdown_link_would_bracket_or_refuse() {
        for name in [
            "Trip(.md",
            "a)b.md",
            "My Trip.md",
            "a<b.md",
            "<a.md",
            "a (>b.md",
        ] {
            let root = workspace(
                "card_names",
                &[
                    ("Travel.md", ""),
                    ("Board.canvas", &board(&["Travel.md", "./Travel.md"])),
                ],
            );
            assert_eq!(
                planned(&root, "Travel.md", name),
                one("Board.canvas", &board(&[name, &format!("./{name}")])),
                "{name}"
            );
        }
    }

    #[test]
    fn a_card_naming_a_path_outside_the_workspace_is_never_followed() {
        let hostile = [
            "//attacker.example/share/x.md",
            "C:/Windows/x.md",
            "/etc/hosts",
            "Notes/../../x.md",
            "https://example.com/x.md",
        ];
        let root = workspace(
            "card_outside",
            &[("Notes/Travel.md", ""), ("Board.canvas", &board(&hostile))],
        );
        let board_path = root.join("Board.canvas").to_string_lossy().to_string();
        for file in hostile {
            let resolved = resolve_relative(&root, &board_path, file);
            assert!(
                resolved.is_none_or(|path| path.starts_with(&root)),
                "{file} resolved outside the workspace"
            );
        }
        assert!(planned(&root, "Notes", "Trips").is_empty());
    }

    #[test]
    fn a_name_no_link_can_spell_leaves_the_links_alone() {
        let root = workspace(
            "hash_name",
            &[("Travel.md", ""), ("Index.md", "[[Travel]] [t](Travel.md)")],
        );
        assert!(planned(&root, "Travel.md", "C# notes.md").is_empty());
    }

    #[test]
    fn a_note_renamed_to_a_name_the_index_skips_keeps_its_wikilinks() {
        for renamed in ["flow.d2", "flow.ipynb", ".Untitled.md"] {
            let root = workspace(
                "leaves_by_name",
                &[
                    ("Untitled.md", ""),
                    ("Z.md", "---\naliases: [flow]\n---\n"),
                    (
                        "Index.md",
                        "[[Untitled]] [[Untitled.md]] [u](Untitled.md) [[flow]]",
                    ),
                    ("Board.canvas", &board(&["Untitled.md"])),
                ],
            );
            // Only wikilinks resolve through the index; a markdown link or a
            // card reaches any file.
            assert_eq!(
                planned(&root, "Untitled.md", renamed),
                BTreeMap::from([
                    ("Board.canvas".to_string(), board(&[renamed])),
                    (
                        "Index.md".to_string(),
                        format!("[[Untitled]] [[Untitled.md]] [u]({renamed}) [[flow]]")
                    ),
                ]),
                "{renamed}"
            );
        }
    }

    #[test]
    fn a_same_named_note_never_takes_a_link_to_a_note_leaving_the_index() {
        let root = workspace(
            "leaves_same_stem",
            &[
                ("Untitled.md", "[[drawing]]"),
                ("Other/drawing.md", ""),
                ("Index.md", "[[Untitled]] [[drawing]]"),
            ],
        );
        // `[[drawing]]` reaches Other/drawing.md before the rename and after it.
        assert!(planned(&root, "Untitled.md", "drawing.excalidraw").is_empty());
    }

    #[test]
    fn a_folder_moved_out_of_the_index_keeps_the_wikilinks_into_it() {
        for renamed in [".notes", "node_modules"] {
            let root = workspace(
                "leaves_by_place",
                &[
                    ("Notes/Travel.md", ""),
                    ("Index.md", "[[Notes/Travel]] [t](Notes/Travel.md)"),
                ],
            );
            assert_eq!(
                planned(&root, "Notes", renamed),
                one(
                    "Index.md",
                    &format!("[[Notes/Travel]] [t]({renamed}/Travel.md)")
                ),
                "{renamed}"
            );
        }
    }

    #[test]
    fn the_preview_of_a_rename_out_of_the_index_lists_only_what_it_rewrites() {
        let root = workspace(
            "leaves_preview",
            &[
                ("Untitled.md", ""),
                ("Other/drawing.md", ""),
                ("Index.md", "[[Untitled]] [[drawing]]"),
                ("Plan.md", "[u](Untitled.md)"),
            ],
        );
        let grants = GrantRegistry::default();
        grants.grant_workspace(&root).unwrap();
        let from = root.join("Untitled.md");

        let preview = relocate(
            &root.to_string_lossy(),
            &from,
            &root.join("drawing.excalidraw"),
            true,
            &grants,
            &VaultStore::default(),
        )
        .unwrap();

        let listed: Vec<String> = preview
            .files
            .iter()
            .map(|file| relative(&root, &file.path))
            .collect();
        let untouched = from.exists() && !root.join("drawing.excalidraw").exists();
        fs::remove_dir_all(&root).unwrap();
        assert_eq!(listed, ["Plan.md"]);
        assert!(untouched);
    }

    #[test]
    fn a_file_entering_the_index_pins_the_links_it_would_steal() {
        for renamed in ["flow.md", "flow.canvas"] {
            // `Notes/Day.md` would lose its link to the same-folder tie-break.
            let root = workspace(
                "enters_folder",
                &[
                    ("Notes/flow.d2", "a -> b"),
                    ("Notes/Day.md", "[[flow]] [[flow#Day|shown]]"),
                    ("Other/flow.md", ""),
                    ("Other/Log.md", "[[flow]]"),
                ],
            );
            assert_eq!(
                planned(&root, "Notes/flow.d2", &format!("Notes/{renamed}")),
                one("Notes/Day.md", "[[Other/flow]] [[Other/flow#Day|shown]]"),
                "{renamed}"
            );
        }

        // And here to the shorter path.
        let root = workspace(
            "enters_shorter",
            &[
                ("flow.d2", "a -> b"),
                ("Other/flow.md", ""),
                ("Notes/Day.md", "[[flow]] [[nowhere]]"),
            ],
        );
        assert_eq!(
            planned(&root, "flow.d2", "flow.md"),
            one("Notes/Day.md", "[[Other/flow]] [[nowhere]]")
        );
    }

    #[test]
    fn a_file_entering_the_index_brings_the_aliases_it_declares() {
        let aliased = "---\naliases: [Trip]\n---\n";
        let with_bom_and_crlf = format!("\u{feff}{}", aliased.replace('\n', "\r\n"));
        for content in [aliased, &with_bom_and_crlf] {
            // Between two notes of one folder the first in path order wins.
            for (entering, day) in [("About", Some("[[Middle]]")), ("Zed", None)] {
                let before = format!("{entering}.d2");
                let root = workspace(
                    "enters_alias",
                    &[
                        (&before, content),
                        ("Middle.md", aliased),
                        ("Day.md", "[[Trip]]"),
                    ],
                );
                assert_eq!(
                    planned(&root, &before, &format!("{entering}.md")),
                    day.map_or_else(BTreeMap::new, |day| one("Day.md", day)),
                    "{entering} {content:?}"
                );
            }
        }
    }

    #[test]
    fn a_folder_entering_the_index_pins_the_links_its_notes_would_capture() {
        for skipped in [".drafts", "node_modules"] {
            let root = workspace(
                "enters_by_place",
                &[
                    (&format!("{skipped}/flow.md"), "[[plan]]"),
                    (&format!("{skipped}/deep/plan.md"), ""),
                    ("Archive/2025/flow.md", ""),
                    ("Archive/2025/11/plan.md", ""),
                    ("Index.md", "[[flow]] [[plan]] [[Archive/2025/flow]]"),
                ],
            );
            assert_eq!(
                planned(&root, skipped, "drafts"),
                one(
                    "Index.md",
                    "[[2025/flow]] [[11/plan]] [[Archive/2025/flow]]"
                ),
                "{skipped}"
            );
        }
    }

    #[test]
    fn what_the_index_still_skips_captures_nothing() {
        let workspace_with = |file: &str| {
            workspace(
                "stays_out",
                &[
                    (file, ""),
                    ("Other/flow.md", ""),
                    ("Notes/Day.md", "[[flow]]"),
                ],
            )
        };
        for (file, from, to) in [
            ("Notes/flow.d2", "Notes/flow.d2", "Notes/flow.ipynb"),
            ("Notes/flow.d2", "Notes/flow.d2", "Notes/.flow.md"),
            (".drafts/flow.md", ".drafts", "Notes/.drafts"),
            (".drafts/flow.md", ".drafts", "node_modules"),
            (".drafts/.old/flow.md", ".drafts", "drafts"),
            (".drafts/node_modules/flow.md", ".drafts", "drafts"),
        ] {
            let root = workspace_with(file);
            assert!(planned(&root, from, to).is_empty(), "{file} to {to}");
        }

        // Past the size cap, and not text.
        let root = workspace_with("Notes/flow.d2");
        fs::File::create(root.join("Notes/flow.d2"))
            .unwrap()
            .set_len(SCAN_MAX_FILE_BYTES + 1)
            .unwrap();
        assert!(planned(&root, "Notes/flow.d2", "Notes/flow.md").is_empty());
        let root = workspace_with("Notes/flow.d2");
        fs::write(root.join("Notes/flow.d2"), b"\xff\xfe").unwrap();
        assert!(planned(&root, "Notes/flow.d2", "Notes/flow.md").is_empty());
    }

    #[test]
    fn what_enters_the_index_stays_within_its_caps() {
        // Three notes are indexed, and the walk reaches `a` before `flow.md`.
        for (max_files, max_depth, index) in [
            (5, 3, Some("[[2025/flow]] [[2025/plan]]")),
            (4, 3, Some("[[flow]] [[2025/plan]]")),
            (3, 3, None),
            (5, 2, Some("[[Archive/flow]] [[plan]]")),
        ] {
            let nested = if max_depth == 3 {
                "Other/2025"
            } else {
                "Archive"
            };
            let root = workspace(
                "enters_capped",
                &[
                    (".drafts/a/plan.md", ""),
                    (".drafts/flow.md", ""),
                    (&format!("{nested}/flow.md"), ""),
                    (&format!("{nested}/plan.md"), ""),
                    ("Index.md", "[[flow]] [[plan]]"),
                ],
            );
            let vault = Vault::build_capped(&root, max_files, max_depth).unwrap();
            assert_eq!(
                planned_by(&vault, &root, ".drafts", "drafts"),
                index.map_or_else(BTreeMap::new, |index| one("Index.md", index)),
                "{max_files} files, {max_depth} levels"
            );
        }
    }

    #[test]
    fn a_folder_the_index_holds_part_of_brings_in_the_rest() {
        // `plan.md` is a level too deep until the folder moves up, and the cap
        // has room for it alone beside the three notes already indexed.
        let root = workspace(
            "enters_rest",
            &[
                ("A/B/a.md", ""),
                ("A/B/z/plan.md", ""),
                ("Archive/plan.md", ""),
                ("Index.md", "[[plan]]"),
            ],
        );
        let vault = Vault::build_capped(&root, 4, 3).unwrap();
        assert_eq!(
            planned_by(&vault, &root, "A/B", "B"),
            one("Index.md", "[[Archive/plan]]")
        );
    }

    #[test]
    fn a_link_brings_nothing_into_the_index() {
        let outside = unique_tmp("enters_outside");
        for name in ["flow.md", ".notes/flow.md"] {
            fs::create_dir_all(outside.join(name).parent().unwrap()).unwrap();
            fs::write(outside.join(name), "").unwrap();
        }
        let linked = |target: Option<&Path>, link: &str| {
            let root = workspace(
                "enters_link",
                &[
                    (".real/flow.md", ""),
                    (".real/.notes/flow.md", ""),
                    (".drafts/plan.md", ""),
                    ("Other/2025/flow.md", ""),
                    ("Index.md", "[[flow]]"),
                ],
            );
            let link = in_vault(&root, link);
            link_folder(target.unwrap_or(&root.join(".real")), Path::new(&link));
            root
        };
        // The link itself, a folder holding one, and a folder reached by one.
        for target in [None, Some(outside.as_path())] {
            for (link, from, to) in [
                (".link", ".link", "link"),
                (".drafts/out", ".drafts", "drafts"),
                ("Other/out", "Other/out/.notes", "Other/out/notes"),
            ] {
                let root = linked(target, link);
                assert!(planned(&root, from, to).is_empty(), "{from} {target:?}");
            }
        }
        fs::remove_dir_all(&outside).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_link_to_a_file_and_a_pipe_bring_nothing_into_the_index() {
        for pipe in [false, true] {
            let root = workspace(
                "enters_special",
                &[
                    ("diagram.d2", ""),
                    ("Other/flow.md", ""),
                    ("Notes/Day.md", "[[flow]]"),
                ],
            );
            let entry = root.join("Notes/flow.d2");
            if pipe {
                let made = std::process::Command::new("mkfifo").arg(&entry).status();
                assert!(made.unwrap().success());
            } else {
                std::os::unix::fs::symlink(root.join("diagram.d2"), &entry).unwrap();
            }
            assert!(planned(&root, "Notes/flow.d2", "Notes/flow.md").is_empty());
        }
    }

    #[test]
    fn a_note_named_by_another_path_is_not_one_entering_the_index() {
        // The index holds it at `Real/flow.md`, which it leaves: a link pinned
        // to that path would break.
        for from in ["Shortcut/flow.md", "Sub/../Real/flow.md"] {
            let root = workspace(
                "enters_respelled",
                &[
                    ("Real/flow.md", ""),
                    ("Sub/Other.md", ""),
                    ("Notes/Day.md", "[[flow]]"),
                ],
            );
            link_folder(&root.join("Real"), &root.join("Shortcut"));
            assert!(planned(&root, from, "Notes/flow.md").is_empty(), "{from}");
        }
    }

    #[cfg(any(windows, target_os = "macos"))]
    #[test]
    fn a_rename_in_other_letters_brings_nothing_into_the_index() {
        for (from, to) in [("Notes", "notes"), ("notes", "Archive")] {
            let root = workspace(
                "enters_case",
                &[
                    ("Notes/flow.md", ""),
                    ("Notes/Day.md", "[[flow]]"),
                    ("Other/flow.md", ""),
                    ("Other/Log.md", "[[flow]]"),
                ],
            );
            assert!(planned(&root, from, to).is_empty(), "{from} to {to}");
        }
    }

    #[cfg(any(windows, target_os = "macos"))]
    #[test]
    fn a_link_spelled_in_another_case_follows_the_move() {
        let root = workspace(
            "case",
            &[
                ("Notes/Travel.md", ""),
                ("Index.md", "[t](notes/travel.md)"),
            ],
        );
        assert_eq!(
            planned(&root, "Notes", "Trips"),
            one("Index.md", "[t](Trips/travel.md)")
        );
    }

    #[test]
    fn a_file_changed_after_planning_keeps_its_new_content() {
        let root = workspace(
            "changed",
            &[
                ("Travel.md", ""),
                ("A.md", "[[Travel]]"),
                ("B.md", "[[Travel]]"),
            ],
        );
        let vault = Vault::build(&root).unwrap();
        let rewrites = plan(&vault, &root.join("Travel.md"), &root.join("Trip.md")).unwrap();
        fs::write(root.join("B.md"), "[[Travel]] edited meanwhile").unwrap();
        let grants = GrantRegistry::default();
        grants.grant_workspace(&root).unwrap();

        let (files, failed) = write_rewrites(&grants, rewrites);

        let a = fs::read_to_string(root.join("A.md")).unwrap();
        let b = fs::read_to_string(root.join("B.md")).unwrap();
        fs::remove_dir_all(&root).unwrap();
        let written: Vec<String> = files.iter().map(|f| relative(&root, &f.path)).collect();
        assert_eq!(written, ["A.md"]);
        assert_eq!(relative(&root, &failed.expect("B.md changed").path), "B.md");
        assert_eq!(a, "[[Trip]]");
        assert_eq!(b, "[[Travel]] edited meanwhile");
    }

    #[test]
    fn only_a_spelling_no_folder_lists_is_the_entry_respelled() {
        let root = workspace("respelled", &[("Note.md", ""), ("Other.md", "")]);
        let note = root.join("Note.md");
        for folder in ["Docs", "Sub"] {
            fs::create_dir(root.join(folder)).unwrap();
        }
        // Three other entries that open what an entry here opens.
        fs::hard_link(&note, root.join("Alias.md")).unwrap();
        fs::hard_link(&note, root.join("Sub").join("Note.md")).unwrap();
        link_folder(&root.join("Docs"), &root.join("Shortcut"));

        // The name it has, another note, a name nothing has, and the other
        // entries for the same file, however their names are spelled.
        for not_itself in [
            "Note.md",
            "Other.md",
            "Free.md",
            "Alias.md",
            "alias.md",
            "Sub/note.md",
        ] {
            assert!(!respelled(&note, &root.join(not_itself)), "{not_itself}");
        }
        // A link opens what it points at, which is not the link respelled.
        assert!(!respelled(&root.join("Shortcut"), &root.join("docs")));
        // The same letters in another case reach the entry only where the
        // filesystem ignores case, which is where they are its own name.
        for (entry, other_case) in [("Note.md", "note.md"), ("Docs", "docs")] {
            let reached = root.join(other_case).exists();
            assert_eq!(
                respelled(&root.join(entry), &root.join(other_case)),
                reached
            );
        }
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_destination_outside_the_workspace_is_refused() {
        let root = workspace("outside", &[("Travel.md", "")]);
        let vault = Vault::build(&root).unwrap();
        let outside = unique_tmp("outside_target");
        assert!(plan(&vault, &root.join("Travel.md"), &outside.join("Travel.md")).is_err());
        fs::remove_dir_all(&root).unwrap();
        fs::remove_dir_all(&outside).unwrap();
    }

    #[test]
    fn a_move_that_names_git_at_either_end_is_refused() {
        let root = workspace("git_dir", &[("Travel.md", ""), ("hooks/pre-commit", "")]);
        let vault = Vault::build(&root).unwrap();
        // The folder is inside the workspace, so the lexical check alone
        // would plan the move that makes its hook git's.
        assert!(plan(&vault, &root.join("hooks"), &root.join(".git")).is_err());
        assert!(plan(&vault, &root.join("hooks"), &root.join("sub/.GIT")).is_err());
        assert!(plan(&vault, &root.join(".git/config"), &root.join("config")).is_err());
        assert!(plan(&vault, &root.join("hooks"), &root.join("scripts")).is_ok());
        fs::remove_dir_all(&root).unwrap();
    }

    /// The links moving `from` to `to` breaks for good, counted by the file
    /// holding them.
    fn stranded(root: &Path, from: &str, to: &str) -> BTreeMap<String, usize> {
        let vault = Vault::build(root).unwrap();
        let counted = stranded_by(&vault, root, from, to);
        fs::remove_dir_all(root).unwrap();
        counted
    }

    fn stranded_by(vault: &Vault, root: &Path, from: &str, to: &str) -> BTreeMap<String, usize> {
        let plan = super::plan(vault, &root.join(from), &root.join(to)).unwrap();
        plan.stranded
            .into_iter()
            .map(|file| (relative(root, &file.path), file.links))
            .collect()
    }

    fn counts(files: &[(&str, usize)]) -> BTreeMap<String, usize> {
        files
            .iter()
            .map(|(path, links)| (path.to_string(), *links))
            .collect()
    }

    #[test]
    fn a_link_to_a_note_shadowed_at_the_root_is_stranded() {
        let root = workspace(
            "stranded_shadowed",
            &[
                ("Notes/Travel.md", ""),
                ("Archive/Travel.md", ""),
                (
                    "Notes/Day.md",
                    "[[Archive/Travel]] ![[Archive/Travel#Day|shown]] [[Travel]] [t](../Archive/Travel.md) [[Nowhere]]",
                ),
                ("Archive/Log.md", "[[Travel]]"),
            ],
        );
        assert_eq!(
            stranded(&root, "Archive/Travel.md", "Travel.md"),
            counts(&[("Notes/Day.md", 2)])
        );
    }

    #[test]
    fn a_link_to_a_name_no_link_can_spell_is_stranded() {
        let files = [
            ("Travel.md", ""),
            (
                "Index.md",
                "[[Travel]] ![[travel.md|shown]] [t](Travel.md#Day) ![t](<./Travel.md>)\n`[[Travel]]` [gone](Missing.md) [[Nowhere]] [out](../../Travel.md)\n",
            ),
            (
                "Board.canvas",
                &board(&["Travel.md", "./Travel.md", "x.md"]),
            ),
            ("Log.md", "text"),
        ];
        let root = workspace("stranded_hash", &files);
        assert_eq!(
            stranded(&root, "Travel.md", "C# notes.md"),
            counts(&[("Board.canvas", 2), ("Index.md", 4)])
        );

        // These end a wikilink's target, and a path may hold them.
        for renamed in ["a[b.md", "a]b.md", "a|b.md"] {
            let root = workspace("stranded_brackets", &files);
            assert_eq!(
                stranded(&root, "Travel.md", renamed),
                counts(&[("Index.md", 2)]),
                "{renamed}"
            );
        }
    }

    #[test]
    fn a_destination_neither_form_can_hold_is_stranded() {
        let files = [
            ("Travel.md", ""),
            (
                "Index.md",
                "[t](Travel.md) [u](<Travel.md>) [v](Travel.md#a>b) [[Travel]]",
            ),
            ("Board.canvas", &board(&["Travel.md"])),
        ];
        // Each name needs brackets for its space or parenthesis, and a bare
        // form for its angle bracket.
        for (renamed, links) in [("a <b.md", 3), ("a(>b.md", 3), ("<a).md", 3)] {
            let root = workspace("stranded_forms", &files);
            assert_eq!(
                stranded(&root, "Travel.md", renamed),
                counts(&[("Index.md", links)]),
                "{renamed}"
            );
        }
        // Only the heading holding `>` keeps out the brackets these need.
        for renamed in ["My Trip.md", "Trip(.md"] {
            let root = workspace("stranded_forms", &files);
            assert_eq!(
                stranded(&root, "Travel.md", renamed),
                counts(&[("Index.md", 1)]),
                "{renamed}"
            );
        }
        let root = workspace("stranded_forms", &files);
        assert_eq!(stranded(&root, "Travel.md", "a<b.md"), counts(&[]));
    }

    #[test]
    fn a_wikilink_to_a_note_leaving_the_index_is_stranded() {
        for renamed in ["flow.d2", "flow.ipynb", "flow.excalidraw", ".Untitled.md"] {
            for other in ["Other/Unrelated.md", "Other/Untitled.md"] {
                let root = workspace(
                    "stranded_leaves",
                    &[
                        ("Untitled.md", "[[flow]] [[Index]]"),
                        ("Z.md", "---\naliases: [flow]\n---\n"),
                        (other, ""),
                        (
                            "Index.md",
                            "[[Untitled]] [[Untitled.md]] [u](Untitled.md) [[flow]]",
                        ),
                        ("Board.canvas", &board(&["Untitled.md"])),
                    ],
                );
                assert_eq!(
                    stranded(&root, "Untitled.md", renamed),
                    counts(&[("Index.md", 2)]),
                    "{renamed} beside {other}"
                );
            }
        }
    }

    #[test]
    fn a_folder_strands_the_links_into_it_and_inside_it() {
        let files = [
            ("Notes/Travel.md", "[c](Cooking.md) [home](../Index.md)"),
            ("Notes/Cooking.md", "[[Travel]] [[Index]]"),
            ("Notes/pic.png", "png"),
            (
                "Index.md",
                "[t](Notes/Travel.md) [[Notes/Travel]] [[Cooking]] ![p](Notes/pic.png)",
            ),
            (
                "Board.canvas",
                &board(&["Notes/Travel.md", "Notes/pic.png"]),
            ),
        ];
        // Out of the index, a wikilink to a note inside is lost, one from a
        // note beside it included; a path still reaches it.
        for renamed in [".notes", "node_modules"] {
            let root = workspace("stranded_folder", &files);
            assert_eq!(
                stranded(&root, "Notes", renamed),
                counts(&[("Index.md", 2), ("Notes/Cooking.md", 1)]),
                "{renamed}"
            );
        }
        // Under a name no link can spell, a path to a note inside is lost; its
        // wikilinks need not spell the folder.
        let root = workspace("stranded_folder", &files);
        assert_eq!(
            stranded(&root, "Notes", "C# notes"),
            counts(&[("Board.canvas", 2), ("Index.md", 2)])
        );
    }

    #[test]
    fn a_wikilink_drops_a_folder_it_cannot_spell_when_the_name_alone_reaches_the_note() {
        let files = [
            ("A/Notes/Travel.md", ""),
            ("Index.md", "[[A/Notes/Travel]] [[Notes/Travel#Day|shown]]"),
            // A note of that name beside the link is what the name reaches.
            ("Archive/Travel.md", ""),
            ("Archive/Log.md", "[[Notes/Travel]]"),
        ];
        let moves = ("A/Notes", "A/C# notes");
        let root = workspace("drops_folder", &files[..2]);
        assert_eq!(
            planned(&root, moves.0, moves.1),
            one("Index.md", "[[Travel]] [[Travel#Day|shown]]")
        );
        let root = workspace("drops_folder", &files[..2]);
        assert_eq!(stranded(&root, moves.0, moves.1), counts(&[]));

        // Only as much of the path is dropped as has to be.
        let root = workspace(
            "drops_folder",
            &[
                ("A/Notes/Sub/Travel.md", ""),
                ("Index.md", "[[Notes/Sub/Travel]]"),
            ],
        );
        assert_eq!(
            planned(&root, moves.0, moves.1),
            one("Index.md", "[[Sub/Travel]]")
        );

        let root = workspace("drops_folder", &files);
        assert_eq!(stranded(&root, moves.0, moves.1)["Archive/Log.md"], 1);
    }

    #[test]
    fn a_moved_note_strands_links_of_its_own() {
        let root = workspace(
            "stranded_own",
            &[
                (
                    "C# notes/Day.md",
                    "[c](Cooking.md) [[Cooking]] [home](../Index.md) [gone](Missing.md)",
                ),
                ("C# notes/Cooking.md", ""),
                ("Index.md", ""),
            ],
        );
        assert_eq!(
            stranded(&root, "C# notes/Day.md", "Day.md"),
            counts(&[("C# notes/Day.md", 1)])
        );

        // Beside its new place a same-named note shadows the one at the root.
        let root = workspace(
            "stranded_own_wikilink",
            &[
                ("Day.md", "[[Travel]]"),
                ("Travel.md", ""),
                ("Archive/Travel.md", ""),
            ],
        );
        assert_eq!(
            stranded(&root, "Day.md", "Archive/Day.md"),
            counts(&[("Day.md", 1)])
        );
    }

    #[test]
    fn a_link_a_move_takes_from_another_note_is_stranded() {
        let root = workspace(
            "stranded_taken",
            &[
                ("Travel.md", ""),
                ("Notes/Trip.md", ""),
                ("Notes/Day.md", "[[Travel]]"),
                ("Index.md", "[[Travel]]"),
            ],
        );
        assert_eq!(
            stranded(&root, "Notes/Trip.md", "Notes/Travel.md"),
            counts(&[("Notes/Day.md", 1)])
        );
    }

    #[test]
    fn a_stranded_link_past_the_index_cap_is_counted() {
        let filler: String = (0..crate::vault::note::MAX_LINKS_PER_NOTE)
            .map(|i| format!("[[Other{i}]]\n"))
            .collect();
        let root = workspace(
            "stranded_cap",
            &[
                ("Travel.md", ""),
                ("Index.md", &format!("{filler}[[Travel]]\n")),
                ("Log.md", &format!("{filler}[[Nowhere]]\n")),
            ],
        );
        assert_eq!(
            stranded(&root, "Travel.md", "C# notes.md"),
            counts(&[("Index.md", 1)])
        );
    }

    #[test]
    fn stranded_links_are_counted_in_the_file_on_disk() {
        for (edited, expected) in [
            ("no links now", counts(&[])),
            ("[[Travel]]\r\n[[Travel]]", counts(&[("Index.md", 2)])),
        ] {
            let root = workspace(
                "stranded_edited",
                &[("Travel.md", ""), ("Index.md", "[[Travel]]")],
            );
            let vault = Vault::build(&root).unwrap();
            fs::write(root.join("Index.md"), edited).unwrap();
            let counted = stranded_by(&vault, &root, "Travel.md", "C#.md");
            fs::remove_dir_all(&root).unwrap();
            assert_eq!(counted, expected, "{edited}");
        }
    }

    #[test]
    fn a_move_whose_links_all_follow_strands_nothing() {
        let files = [
            (
                "Notes/Travel.md",
                "[c](Cooking.md) [[Cooking]] [x](Missing.md)",
            ),
            ("Notes/Cooking.md", ""),
            ("Archive/Travel.md", "[[Travel]]"),
            (
                "Index.md",
                "[t](Notes/Travel.md) [[Notes/Travel]] [[Nowhere]] [out](../Travel.md) `[[Travel]]`",
            ),
            (
                "Board.canvas",
                &board(&["Notes/Travel.md", "../x.md", "C#.md"]),
            ),
        ];
        for (from, to) in [
            ("Notes/Travel.md", "Notes/Trip.md"),
            ("Notes/Travel.md", "Deep/er/Travel.md"),
            ("Notes", "Recipes"),
            ("Index.md", "Archive/Index.md"),
            ("Board.canvas", "Notes/Board.canvas"),
        ] {
            let root = workspace("stranded_none", &files);
            assert_eq!(stranded(&root, from, to), counts(&[]), "{from} to {to}");
        }
    }

    #[test]
    fn a_file_is_read_only_for_the_links_a_move_affects() {
        for (links, refused) in [("[[Index]] [i](Index.md)", false), ("[[Travel]]", true)] {
            let root = workspace(
                "read_only_affected",
                &[("Travel.md", ""), ("Index.md", ""), ("Log.md", links)],
            );
            let vault = Vault::build(&root).unwrap();
            fs::remove_file(root.join("Log.md")).unwrap();
            let planned = super::plan(&vault, &root.join("Travel.md"), &root.join("C#.md"));
            fs::remove_dir_all(&root).unwrap();
            assert_eq!(planned.is_err(), refused, "{links}");
        }
    }
}
