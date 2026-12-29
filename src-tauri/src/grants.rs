//! Backend-managed filesystem grants: every filesystem command validates its
//! path against this registry. Grants are minted only from backend-observed
//! events (CLI args, drag-and-drop, native dialogs, a folder the user allows
//! in an MCP client's prompt), never from a bare webview- or model-supplied
//! path. See docs/security/threat-model.md.

use std::collections::HashSet;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::extensions::{has_extension, IMAGE_EXTENSIONS, MEDIA_EXTENSIONS};

/// The list's own cap (`MAX_RECENT` in `useTabs.ts`), held here too since the
/// renderer writes the list.
#[cfg(desktop)]
const MAX_RECENT_WORKSPACES: usize = 10;

/// Managed state holding every path the webview may touch this session.
#[derive(Default)]
pub struct GrantRegistry {
    inner: Mutex<Grants>,
}

#[derive(Default)]
struct Grants {
    /// Open workspace roots: recursive read + write.
    workspaces: HashSet<PathBuf>,
    /// Loose files, opened or saved under a new name: exact-path read, write
    /// (autosave), watch.
    files: HashSet<PathBuf>,
    /// Folders holding a loose file: the image, audio, and video files in them
    /// load as that document's assets, through the asset protocol and in
    /// exports only.
    document_dirs: HashSet<PathBuf>,
    /// Approved export destination folders: recursive write, plus the prune
    /// a repeat website export performs over its own previous output.
    export_dirs: HashSet<PathBuf>,
    /// Approved single-file export targets: exact-path write only.
    export_files: HashSet<PathBuf>,
    /// Folder picked for a plugin install, consumed once by `install_plugin`.
    pending_plugin_dir: Option<PathBuf>,
}

/// Whether `path` names a `.git` directory or anything below one. Judged by
/// name, case-insensitively, since git itself finds its directory that way
/// on a volume that ignores case, and without the dots and spaces the name
/// ends in, since it lands as `.git` where Win32 trims them.
pub fn names_git_dir(path: &Path) -> bool {
    path.components().any(|component| {
        let name = component.as_os_str().to_string_lossy();
        name.trim_end_matches(TRIMMED_BY_WIN32)
            .eq_ignore_ascii_case(".git")
    })
}

/// What Win32 drops from the end of a name, unless the path carries the
/// `\\?\` prefix.
pub(crate) const TRIMMED_BY_WIN32: [char; 2] = ['.', ' '];

/// Refuse a `path` holding a name Win32 reads as another, since the entry
/// checked is then not the one used: one whose end it drops, or one with a `/`
/// in it, which only a `\\?\` path can hold and which is a separator without
/// that prefix. `\\?\C:\ws\out.` is another entry once spelled without the
/// prefix, and `C:\ws\out ` is another once a name follows it.
#[cfg(windows)]
pub(crate) fn refuse_rewritten(path: &Path, requested: &Path) -> Result<(), String> {
    use std::path::Component;
    let is_rewritten = |name: &std::ffi::OsStr| {
        let name = name.to_string_lossy();
        name.ends_with(TRIMMED_BY_WIN32) || name.contains('/')
    };
    let rewritten = path
        .components()
        .any(|part| matches!(part, Component::Normal(name) if is_rewritten(name)));
    if rewritten {
        return Err(format!(
            "{} leads through a name Windows reads as another, such as one ending in a dot or a space",
            requested.display()
        ));
    }
    Ok(())
}

/// Only Win32 rewrites a name.
#[cfg(not(windows))]
pub(crate) fn refuse_rewritten(_: &Path, _: &Path) -> Result<(), String> {
    Ok(())
}

/// Whether `path` holds a name [`refuse_rewritten`] refuses.
pub(crate) fn win32_rewrites(path: &Path) -> bool {
    refuse_rewritten(path, path).is_err()
}

/// `path` resolved, for a caller that goes on to use either spelling. The outer
/// error refuses the path, and the inner one is the lookup's own. A link can
/// lead from a path that holds no name Win32 rewrites to one that does.
pub(crate) fn resolve(path: &Path) -> Result<io::Result<PathBuf>, String> {
    refuse_rewritten(path, path)?;
    let resolved = path.canonicalize();
    if let Ok(canonical) = &resolved {
        refuse_rewritten(canonical, path)?;
    }
    Ok(resolved)
}

/// Denials echo only the requested path, never the grant list.
fn denied(path: &Path) -> String {
    format!(
        "path is outside the allowed workspaces and files: {}",
        path.display()
    )
}

/// Canonicalize tolerating a not-yet-existing tail; a `..` in the missing tail
/// makes `file_name()` return `None` and is rejected. So is a link in that
/// tail: nothing shows where it leads, and the read or write that comes next
/// would follow it there. An entry the tail names that is there after all (a
/// file, when a separator follows it) is known by its name on disk.
fn canonicalize_lenient(path: &Path) -> Result<PathBuf, String> {
    // Asked at every level: the fallback below looks each ancestor up in turn.
    refuse_legacy_device(path)?;
    if let Ok(canonical) = resolve(path)? {
        return Ok(canonical);
    }
    let parent = path.parent().ok_or_else(|| denied(path))?;
    let name = path.file_name().ok_or_else(|| denied(path))?;
    // On Windows `name:stream` opens a stream of `name`, through `name` when
    // it is a link, and is not a link itself.
    let names_a_stream = cfg!(windows) && name.to_string_lossy().contains(':');
    // Asked of the rebuilt path, the one a caller opens: as spelled, a
    // trailing separator makes the lookup go through the link.
    let rebuilt = canonicalize_lenient(parent)?.join(name);
    if names_a_stream || is_symlink(&rebuilt) {
        return Err(denied(path));
    }
    let on_disk = resolve(&rebuilt).map_err(|_| denied(path))?;
    Ok(on_disk.unwrap_or(rebuilt))
}

fn is_media_file(canonical: &Path) -> bool {
    let is_media =
        has_extension(canonical, IMAGE_EXTENSIONS) || has_extension(canonical, MEDIA_EXTENSIONS);
    is_media && canonical.is_file()
}

/// True for a link whose target is missing too, which `exists()` reports as
/// absent. On Windows a junction is one.
pub(crate) fn is_symlink(path: &Path) -> bool {
    path.symlink_metadata()
        .is_ok_and(|meta| meta.file_type().is_symlink())
}

/// Refuse a path that names a network share or a device, unless a grant
/// already sits on that share. Resolving one connects to the host, which can
/// hand it the user's credentials, and a renderer or a model can name any host
/// it likes.
#[cfg(windows)]
fn refuse_remote(grants: &Grants, path: &Path) -> Result<(), String> {
    use std::path::{Component, Prefix};
    refuse_legacy_device(path)?;
    let Some(Component::Prefix(prefix)) = path.components().next() else {
        // Windows resolves these as a share or a device though `Path` finds no
        // prefix: `\??\` is the namespace holding both, and `\\host\\share`
        // reaches `\\host\share`.
        let spelled = path.as_os_str().as_encoded_bytes();
        let two_separators = matches!(spelled, [b'\\' | b'/', b'\\' | b'/', ..]);
        return if spelled.starts_with(br"\??\") || two_separators {
            Err(remote(path))
        } else {
            Ok(())
        };
    };
    let share = match prefix.kind() {
        Prefix::Disk(_) | Prefix::VerbatimDisk(_) => return Ok(()),
        Prefix::UNC(server, share) | Prefix::VerbatimUNC(server, share) => (server, share),
        Prefix::Verbatim(_) | Prefix::DeviceNS(_) => return Err(remote(path)),
    };
    let on_share = |root: &PathBuf| match root.components().next() {
        Some(Component::Prefix(known)) => matches!(
            known.kind(),
            Prefix::UNC(server, name) | Prefix::VerbatimUNC(server, name) if (server, name) == share
        ),
        _ => false,
    };
    let mut granted = grants
        .workspaces
        .iter()
        .chain(&grants.files)
        .chain(&grants.export_dirs)
        .chain(&grants.export_files);
    if granted.any(on_share) {
        Ok(())
    } else {
        Err(remote(path))
    }
}

/// Refuse a legacy DOS device name (`NUL`, `COM3`, `x\NUL`), which Win32 opens
/// as `\\.\<name>` though `Path` finds no prefix in it. Windows is asked how
/// it would rewrite the path, which looks nothing up: the names that count
/// changed with Windows 11.
#[cfg(windows)]
fn refuse_legacy_device(path: &Path) -> Result<(), String> {
    use std::path::{Component, Prefix};
    let rewritten = std::path::absolute(path).unwrap_or_default();
    match rewritten.components().next() {
        Some(Component::Prefix(prefix)) if matches!(prefix.kind(), Prefix::DeviceNS(_)) => {
            Err(remote(path))
        }
        _ => Ok(()),
    }
}

#[cfg(windows)]
fn remote(path: &Path) -> String {
    format!(
        "{} is a network or device path, which is never looked up",
        path.display()
    )
}

/// Only Windows resolves a path by connecting to the host it names.
#[cfg(not(windows))]
fn refuse_remote(_: &Grants, _: &Path) -> Result<(), String> {
    Ok(())
}

/// Only Win32 rewrites a file name into a device.
#[cfg(not(windows))]
fn refuse_legacy_device(_: &Path) -> Result<(), String> {
    Ok(())
}

impl GrantRegistry {
    fn lock(&self) -> Result<std::sync::MutexGuard<'_, Grants>, String> {
        self.inner.lock().map_err(|e| format!("Lock error: {e}"))
    }

    /// Grant recursive read + write on an existing workspace root.
    pub fn grant_workspace(&self, root: &Path) -> Result<PathBuf, String> {
        let canonical = resolve(root)?.map_err(|_| denied(root))?;
        self.lock()?.workspaces.insert(canonical.clone());
        Ok(canonical)
    }

    /// Grant a root already resolved and shown to the user, as it stands:
    /// resolving it again could follow a link swapped in since, to a folder
    /// they never saw.
    #[cfg(desktop)]
    pub fn grant_resolved_workspace(&self, resolved: PathBuf) -> Result<(), String> {
        self.lock()?.workspaces.insert(resolved);
        Ok(())
    }

    /// Not wired to any command yet: grants stay session-scoped; kept as the
    /// API for a future explicit-revoke flow.
    #[cfg_attr(not(test), allow(dead_code))]
    pub fn revoke_workspace(&self, root: &Path) {
        if let Ok(canonical) = root.canonicalize() {
            if let Ok(mut grants) = self.lock() {
                grants.workspaces.remove(&canonical);
            }
        }
    }

    /// Grant exact-path read + write + watch on an existing loose file, and
    /// asset loading for the media in its folder (`ensure_document_asset`).
    pub fn grant_file(&self, path: &Path) -> Result<PathBuf, String> {
        let canonical = resolve(path)?.map_err(|_| denied(path))?;
        // A folder passed as a file (a hand-edited settings entry) records nothing.
        let document_dir = canonical
            .parent()
            .filter(|_| canonical.is_file())
            .map(Path::to_path_buf);
        let mut grants = self.lock()?;
        grants.files.insert(canonical.clone());
        grants.document_dirs.extend(document_dir);
        Ok(canonical)
    }

    /// Grant a document the user picked to save under a new name as
    /// `grant_file` grants an opened one. It may not exist yet: the save writes
    /// it, so a target `ensure_writable` would refuse is refused here too.
    #[cfg(desktop)]
    pub fn grant_document_target(&self, path: &Path) -> Result<PathBuf, String> {
        let canonical = canonicalize_lenient(path)?;
        if names_git_dir(&canonical) {
            return Err(denied(path));
        }
        let document_dir = match canonical.parent() {
            Some(dir) if !canonical.is_dir() => dir.to_path_buf(),
            _ => return Err(denied(path)),
        };
        let mut grants = self.lock()?;
        grants.files.insert(canonical.clone());
        grants.document_dirs.insert(document_dir);
        Ok(canonical)
    }

    /// Allow an existing image, audio, or video file inside the folder of a
    /// loose file, judged after symlinks resolve. Serves the asset protocol
    /// and exports only: `ensure_readable` keeps the exact-path rule.
    pub fn ensure_document_asset(&self, path: &str) -> Result<PathBuf, String> {
        let requested = Path::new(path);
        refuse_remote(&*self.lock()?, requested)?;
        let canonical = resolve(requested)?.map_err(|_| denied(requested))?;
        let beside_document = self
            .lock()?
            .document_dirs
            .iter()
            .any(|dir| canonical.starts_with(dir));
        if beside_document && is_media_file(&canonical) {
            Ok(canonical)
        } else {
            Err(denied(requested))
        }
    }

    /// An image, audio, or video file an export may carry: a readable one, or
    /// one beside a loose file. Read the path this returns, not the one asked
    /// for: every symlink in it is resolved.
    pub fn ensure_exportable_media(&self, path: &str) -> Result<PathBuf, String> {
        if let Ok(beside_document) = self.ensure_document_asset(path) {
            return Ok(beside_document);
        }
        let canonical = self.ensure_readable(path)?;
        if is_media_file(&canonical) {
            Ok(canonical)
        } else {
            Err(denied(Path::new(path)))
        }
    }

    /// Grant recursive write on an export destination folder (may not exist yet).
    /// Export flows are desktop-only (native pickers, CLI export).
    #[cfg(desktop)]
    pub fn grant_export_dir(&self, dir: &Path) -> Result<PathBuf, String> {
        let canonical = canonicalize_lenient(dir)?;
        self.lock()?.export_dirs.insert(canonical.clone());
        Ok(canonical)
    }

    /// Grant a website export destination unless it sits inside `workspace`,
    /// a canonical root as `ensure_workspace` returns it: the site would land
    /// among the notes it is made from. `false` is that refusal, with no grant.
    #[cfg(desktop)]
    pub fn grant_export_dir_outside(&self, dir: &Path, workspace: &Path) -> Result<bool, String> {
        let canonical = canonicalize_lenient(dir)?;
        if canonical.starts_with(workspace) {
            return Ok(false);
        }
        self.lock()?.export_dirs.insert(canonical);
        Ok(true)
    }

    /// Grant exact-path write on a single export target (may not exist yet).
    #[cfg(desktop)]
    pub fn grant_export_file(&self, path: &Path) -> Result<PathBuf, String> {
        let canonical = canonicalize_lenient(path)?;
        self.lock()?.export_files.insert(canonical.clone());
        Ok(canonical)
    }

    /// Export grants deliberately do not count as readable: a compromised
    /// renderer cannot read back what an export wrote. (`prune_export_dir`
    /// reads its own manifest in Rust, never through this check.)
    pub fn ensure_readable(&self, path: &str) -> Result<PathBuf, String> {
        let requested = Path::new(path);
        refuse_remote(&*self.lock()?, requested)?;
        let canonical = canonicalize_lenient(requested)?;
        let grants = self.lock()?;
        if grants.files.contains(&canonical)
            || grants.workspaces.iter().any(|w| canonical.starts_with(w))
        {
            Ok(canonical)
        } else {
            Err(denied(requested))
        }
    }

    /// No grant covers a write into a `.git` directory: git reads hooks and
    /// the remote URL from there, so a write into it is code the user's next
    /// commit runs, or a remote the sync token is sent to. An exact-file
    /// grant is held to it as well as a recursive one, since one is minted
    /// for any readable file a new window opens and for every entry the
    /// renderer-writable settings seed names.
    pub fn ensure_writable(&self, path: &str) -> Result<PathBuf, String> {
        let requested = Path::new(path);
        refuse_remote(&*self.lock()?, requested)?;
        let canonical = canonicalize_lenient(requested)?;
        if names_git_dir(&canonical) {
            return Err(format!(
                "path is inside a .git directory, which is never written: {}",
                requested.display()
            ));
        }
        let grants = self.lock()?;
        if grants.files.contains(&canonical) || grants.export_files.contains(&canonical) {
            return Ok(canonical);
        }
        let root = grants
            .workspaces
            .iter()
            .chain(grants.export_dirs.iter())
            .find(|root| canonical.starts_with(root));
        let Some(_root) = root else {
            return Err(denied(requested));
        };
        Ok(canonical)
    }

    /// See [`refuse_remote`]: for a path a caller resolves itself.
    pub fn refuse_remote(&self, path: impl AsRef<Path>) -> Result<(), String> {
        refuse_remote(&*self.lock()?, path.as_ref())
    }

    /// Watching follows the read rule.
    pub fn ensure_watchable(&self, path: &str) -> Result<PathBuf, String> {
        self.ensure_readable(path)
    }

    /// Require `root` to be exactly a granted workspace root, not a path inside one.
    pub fn ensure_workspace(&self, root: &str) -> Result<PathBuf, String> {
        let requested = Path::new(root);
        refuse_remote(&*self.lock()?, requested)?;
        let canonical = resolve(requested)?.map_err(|_| denied(requested))?;
        if self.lock()?.workspaces.contains(&canonical) {
            Ok(canonical)
        } else {
            Err(denied(requested))
        }
    }

    /// Plugin installs start from the desktop-only native folder picker.
    #[cfg(desktop)]
    pub fn set_pending_plugin_dir(&self, dir: PathBuf) {
        if let Ok(mut grants) = self.lock() {
            grants.pending_plugin_dir = Some(dir);
        }
    }

    /// Consume the pending plugin-install folder (one install per pick).
    pub fn take_pending_plugin_dir(&self) -> Option<PathBuf> {
        self.lock().ok()?.pending_plugin_dir.take()
    }

    /// Read the pending plugin-install folder without consuming it, so the
    /// manifest can be inspected for consent before the install.
    pub fn peek_pending_plugin_dir(&self) -> Option<PathBuf> {
        self.lock().ok()?.pending_plugin_dir.clone()
    }

    /// Seed grants from the persisted settings store (open tabs, recent files);
    /// absent keys, corrupt JSON, and deleted paths silently stay denied.
    ///
    /// Trust note: settings.json is renderer-writable, so it can stage grants for
    /// the next launch; that matches the trust it already carries (see docs/security/threat-model.md).
    /// Session restore runs from the desktop-only CLI setup block.
    #[cfg(desktop)]
    pub fn seed_from_settings_json(&self, raw: &str) -> (Vec<PathBuf>, Vec<PathBuf>) {
        let mut workspaces = Vec::new();
        let mut files = Vec::new();
        let Ok(value) = serde_json::from_str::<serde_json::Value>(raw) else {
            return (workspaces, files);
        };
        let behavior = &value["settings"]["behavior"];
        if let Some(tabs) = behavior["openTabs"].as_array() {
            for tab in tabs {
                let path = tab["path"]
                    .as_str()
                    .filter(|path| self.refuse_remote(path).is_ok());
                let Some(path) = path else {
                    continue;
                };
                match tab["kind"].as_str() {
                    // Graph tabs carry the workspace root as their path.
                    Some("folder") | Some("graph") => {
                        if let Ok(canonical) = self.grant_workspace(Path::new(path)) {
                            workspaces.push(canonical);
                        }
                    }
                    Some("file") => {
                        if let Ok(canonical) = self.grant_file(Path::new(path)) {
                            files.push(canonical);
                        }
                    }
                    _ => {}
                }
            }
        }
        if let Some(recent) = behavior["recentFiles"].as_array() {
            for entry in recent {
                if let Some(path) = entry
                    .as_str()
                    .filter(|path| self.refuse_remote(path).is_ok())
                {
                    if let Ok(canonical) = self.grant_file(Path::new(path)) {
                        files.push(canonical);
                    }
                }
            }
        }
        (workspaces, files)
    }

    /// Seed grants on the persisted recent workspaces, so `request_open` takes
    /// one the user picks from the list. Apart from `seed_from_settings_json`
    /// because `glyph mcp` runs that one too, and a client may read what the
    /// user has open, not every folder they ever opened.
    #[cfg(desktop)]
    pub fn seed_recent_workspaces(&self, raw: &str) {
        let value: serde_json::Value = serde_json::from_str(raw).unwrap_or_default();
        let recent = value["settings"]["behavior"]["recentWorkspaces"].as_array();
        for entry in recent.into_iter().flatten().take(MAX_RECENT_WORKSPACES) {
            let path = entry
                .as_str()
                .filter(|path| self.refuse_remote(path).is_ok());
            let resolved = path.and_then(|path| resolve(Path::new(path)).ok()?.ok());
            if let Some(root) = resolved.filter(|root| root.is_dir()) {
                let _ = self.grant_resolved_workspace(root);
            }
        }
    }
}

/// Mirror a directory read grant into the asset-protocol scope; failure is
/// ignored because the protocol keeps denying, which fails closed.
pub fn allow_asset_dir<R: tauri::Runtime>(app: &tauri::AppHandle<R>, dir: &Path) {
    use tauri::Manager;
    let _ = app.asset_protocol_scope().allow_directory(dir, true);
}

/// Mirror a single-file read grant into the runtime asset-protocol scope.
pub fn allow_asset_file<R: tauri::Runtime>(app: &tauri::AppHandle<R>, file: &Path) {
    use tauri::Manager;
    let _ = app.asset_protocol_scope().allow_file(file);
}

/// Spellings a command must refuse before it looks its path up. A host under
/// `.invalid` cannot exist, should a refusal ever come late.
#[cfg(all(test, windows))]
pub(crate) const NEVER_LOOKED_UP: [&str; 6] = [
    r"\\glyph-test-host.invalid\share\notes",
    r"\\?\UNC\glyph-test-host.invalid\share\notes",
    r"\??\UNC\glyph-test-host.invalid\share\notes",
    r"\\glyph-test-host.invalid\\share\notes",
    r"\\.\pipe\glyph",
    "NUL",
];

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::test_support::link_folder;
    use std::fs;
    use tempfile::TempDir;

    #[cfg(windows)]
    #[test]
    fn a_network_or_device_path_is_refused_before_it_resolves() {
        let grants = GrantRegistry::default();
        // Local, so it resolves when looked up: only a refusal keeps it out of the seed.
        let tmp = TempDir::new().unwrap();
        fs::write(tmp.path().join("x.md"), "x").unwrap();
        let nt_local = format!(r"\??\{}", tmp.path().display());
        // A host under `.invalid` cannot exist, should a refusal ever come late.
        for path in [
            r"\\attacker.invalid\share\x.md",
            r"\\?\UNC\attacker.invalid\share\x.md",
            r"\\.\pipe\glyph",
            r"\\?\pipe\glyph",
            // `Path` finds no prefix in the rest; Windows resolves them all the same.
            r"\??\UNC\attacker.invalid\share\x.md",
            r"\??\pipe\glyph",
            nt_local.as_str(),
            r"\\attacker.invalid\\share\x.md",
            r"\/attacker.invalid//share/x.md",
            "//?//UNC/attacker.invalid/share/x.md",
        ] {
            for refusal in [
                grants.ensure_readable(path),
                grants.ensure_writable(path),
                grants.ensure_workspace(path),
                grants.ensure_document_asset(path),
                grants.ensure_exportable_media(path),
            ] {
                let refusal = refusal.unwrap_err();
                assert!(refusal.contains("never looked up"), "{refusal}");
            }
        }
        let seed = serde_json::json!({
            "settings": {
                "behavior": {
                    "openTabs": [{ "kind": "folder", "path": nt_local }],
                    "recentFiles": [format!(r"{nt_local}\x.md")],
                    "recentWorkspaces": [nt_local],
                }
            }
        })
        .to_string();
        let (workspaces, files) = grants.seed_from_settings_json(&seed);
        assert!(workspaces.is_empty() && files.is_empty());
        grants.seed_recent_workspaces(&seed);
        assert!(grants.lock().unwrap().workspaces.is_empty());

        // A share the user already opened stays reachable, and only that one.
        grants
            .grant_resolved_workspace(PathBuf::from("//trusted/notes/vault"))
            .unwrap();
        grants
            .grant_resolved_workspace(PathBuf::from("relative"))
            .unwrap();
        assert!(grants.refuse_remote("//trusted/notes/vault/x.md").is_ok());
        assert!(grants.refuse_remote("//trusted/other/x.md").is_err());
        // The grant vouches for the share as `Path` parses it, no other spelling.
        assert!(grants.refuse_remote("//trusted//notes/vault/x.md").is_err());
        assert!(grants.refuse_remote("relative/x.md").is_ok());
        // One separator stays on the current drive.
        assert!(grants.refuse_remote(r"\notes\x.md").is_ok());
    }

    fn as_str(path: &Path) -> String {
        path.to_string_lossy().to_string()
    }

    #[test]
    fn a_git_directory_is_known_by_the_name_it_lands_on() {
        for path in [
            ".git",
            "ws/.GIT/hooks",
            ".git.",
            ".Git ",
            "ws/.git. ./config",
        ] {
            assert!(names_git_dir(Path::new(path)), "{path:?}");
        }
        for path in [".gitignore", ".git.md", "git", " .git", "..", "...", " "] {
            assert!(!names_git_dir(Path::new(path)), "{path:?}");
        }
    }

    #[test]
    fn a_name_win32_rewrites_is_refused_on_windows_alone() {
        let tmp = TempDir::new().unwrap();
        let grants = GrantRegistry::default();
        grants.grant_workspace(tmp.path()).unwrap();
        for name in ["out.", "out ", "out. .", "..."] {
            for path in [tmp.path().join(name), tmp.path().join(name).join("x.md")] {
                for result in [
                    grants.ensure_readable(&as_str(&path)),
                    grants.ensure_writable(&as_str(&path)),
                ] {
                    assert_eq!(result.is_err(), cfg!(windows), "{path:?}: {result:?}");
                }
            }
        }
        // Only what a name ends in is dropped, and `.` and `..` are no names.
        fs::create_dir(tmp.path().join("a b.c")).unwrap();
        for name in ["a b.c", ".hidden", "a b.c/..", "./a b.c/.", "a b.c/new.md"] {
            let path = tmp.path().join(name);
            assert!(grants.ensure_readable(&as_str(&path)).is_ok(), "{path:?}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_name_win32_rewrites_is_refused_wherever_the_path_holds_it() {
        let tmp = TempDir::new().unwrap();
        let resolved = tmp.path().canonicalize().unwrap();
        let grants = GrantRegistry::default();

        // The last name of a spelling, which leads to the folder granted.
        grants.grant_workspace(tmp.path()).unwrap();
        for end in [" ", ".", ".. ", r"\.\. "] {
            let spelled = format!("{}{end}", tmp.path().display());
            for result in [
                grants.ensure_workspace(&spelled),
                grants.ensure_readable(&spelled),
            ] {
                let refusal = result.unwrap_err();
                assert!(refusal.contains("a dot or a space"), "{refusal}");
            }
        }

        // Where a link leads, though its own path holds none. Two dots, which
        // `mklink` leaves on a name inside a path where it drops a single one.
        let held = resolved.join("out..").join("sub");
        fs::create_dir_all(&held).unwrap();
        fs::write(held.join("pic.png"), "x").unwrap();
        fs::write(held.join("note.md"), "x").unwrap();
        let link = tmp.path().join("link");
        link_folder(&tmp.path().join("out..").join("sub"), &link);
        assert_eq!(link.canonicalize().unwrap(), held);
        let in_link = |name: &str| as_str(&link.join(name));

        // Nothing there is granted, nor would a grant it got by some other
        // way be one to use.
        assert!(grants.grant_workspace(&link).is_err());
        assert!(grants.grant_file(&link.join("note.md")).is_err());
        grants.grant_resolved_workspace(held.clone()).unwrap();
        grants.lock().unwrap().document_dirs.insert(held);
        for result in [
            grants.ensure_workspace(&as_str(&link)),
            grants.ensure_readable(&in_link("note.md")),
            grants.ensure_writable(&in_link("note.md")),
            grants.ensure_writable(&in_link("new.md")),
            grants.ensure_document_asset(&in_link("pic.png")),
        ] {
            // Names the path asked about, not where it leads.
            let refusal = result.unwrap_err();
            assert!(refusal.starts_with(&as_str(tmp.path())), "{refusal}");
        }
        fs::remove_dir_all(resolved.join("out..")).unwrap();
    }

    // Behind the prefix a `/` is part of a name until the path is put together
    // again, and then it is a separator that nothing judged the parts of.
    #[cfg(windows)]
    #[test]
    fn a_slash_behind_the_verbatim_prefix_hides_no_name() {
        let tmp = TempDir::new().unwrap();
        let (ws, outside) = (tmp.path().join("ws"), tmp.path().join("outside"));
        fs::create_dir(&ws).unwrap();
        fs::create_dir(&outside).unwrap();
        fs::write(outside.join("secret.md"), "s").unwrap();
        link_folder(&outside, &ws.join("link"));
        let grants = GrantRegistry::default();
        let resolved = grants.grant_workspace(&ws).unwrap();

        for name in ["link/secret.md", "link/new.md", ".git/config", "out./x.md"] {
            let spelled = format!(r"{}\{name}", resolved.display());
            for result in [
                grants.ensure_readable(&spelled),
                grants.ensure_writable(&spelled),
            ] {
                assert!(result.is_err(), "{spelled}: {result:?}");
            }
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_file_followed_by_a_separator_is_known_by_its_name_on_disk() {
        let tmp = TempDir::new().unwrap();
        fs::write(tmp.path().join("note.md"), "x").unwrap();
        let grants = GrantRegistry::default();
        let resolved = grants.grant_workspace(tmp.path()).unwrap();
        let spelled = format!(r"{}\NOTE.md\", tmp.path().display());
        let on_disk = Ok(resolved.join("note.md"));
        assert_eq!(grants.ensure_readable(&spelled), on_disk);
        assert_eq!(grants.ensure_writable(&spelled), on_disk);
    }

    #[cfg(windows)]
    #[test]
    fn a_legacy_device_name_is_refused_before_it_resolves() {
        let tmp = TempDir::new().unwrap();
        let grants = GrantRegistry::default();
        grants.grant_workspace(tmp.path()).unwrap();
        // A granted folder does not make the name in it a file.
        let in_workspace = as_str(&tmp.path().join("NUL"));
        for path in [
            "NUL",
            "nul",
            "CON",
            "COM3",
            "AUX",
            "PRN",
            "LPT1",
            "CONIN$",
            "CONOUT$",
            "NUL:",
            r"x\NUL",
            r"\NUL",
            "C:NUL",
            in_workspace.as_str(),
        ] {
            for refusal in [
                grants.ensure_readable(path),
                grants.ensure_writable(path),
                grants.ensure_workspace(path),
                grants.ensure_document_asset(path),
                grants.ensure_exportable_media(path),
            ] {
                let refusal = refusal.unwrap_err();
                assert!(refusal.contains("never looked up"), "{path}: {refusal}");
            }
        }

        // Under a folder named like a device, the fallback for a missing file
        // would look that folder up.
        let under_device = as_str(&tmp.path().join("NUL").join("x.md"));
        for path in [r"COM3\x.md", r"x\NUL\y.md", under_device.as_str()] {
            for refusal in [grants.ensure_readable(path), grants.ensure_writable(path)] {
                let refusal = refusal.unwrap_err();
                assert!(refusal.contains("never looked up"), "{path}: {refusal}");
            }
        }

        // A name that only starts like a device's is a file, and so is a
        // device's own name behind the verbatim prefix, which Win32 leaves alone.
        for path in [
            "CONFIG",
            "nullable.md",
            r"notes\COMMON.md",
            r"\\?\C:\notes\NUL",
        ] {
            assert!(grants.refuse_remote(path).is_ok(), "{path}");
        }
        // Windows rewrites no empty path: the lookup fails it, as before.
        let empty = grants.ensure_readable("").unwrap_err();
        assert!(empty.starts_with("path is outside"), "{empty}");
    }

    #[test]
    fn everything_is_denied_by_default() {
        let tmp = TempDir::new().unwrap();
        let file = tmp.path().join("a.md");
        fs::write(&file, "x").unwrap();
        let grants = GrantRegistry::default();

        for result in [
            grants.ensure_readable(&as_str(&file)),
            grants.ensure_writable(&as_str(&file)),
            grants.ensure_watchable(&as_str(&file)),
            grants.ensure_workspace(&as_str(tmp.path())),
        ] {
            let err = result.expect_err("must be denied");
            assert!(
                err.starts_with("path is outside the allowed workspaces and files:"),
                "unexpected message: {err}"
            );
        }
    }

    #[test]
    fn workspace_grant_allows_nested_read_and_write() {
        let tmp = TempDir::new().unwrap();
        let nested = tmp.path().join("sub").join("deep");
        fs::create_dir_all(&nested).unwrap();
        let file = nested.join("note.md");
        fs::write(&file, "x").unwrap();

        let grants = GrantRegistry::default();
        grants.grant_workspace(tmp.path()).unwrap();

        assert!(grants.ensure_readable(&as_str(&file)).is_ok());
        assert!(grants.ensure_writable(&as_str(&file)).is_ok());
        assert!(grants.ensure_watchable(&as_str(tmp.path())).is_ok());
        assert!(grants.ensure_workspace(&as_str(tmp.path())).is_ok());
        // A path nested inside is not the workspace root itself.
        assert!(grants.ensure_workspace(&as_str(&nested)).is_err());
    }

    #[test]
    fn a_git_directory_inside_a_grant_is_never_writable() {
        let tmp = TempDir::new().unwrap();
        let ws = tmp.path().join("ws");
        let hooks = ws.join(".git").join("hooks");
        fs::create_dir_all(&hooks).unwrap();
        let hook = hooks.join("pre-commit");
        fs::write(&hook, "#!/bin/sh\n").unwrap();
        let config = ws.join(".git").join("config");
        fs::write(&config, "").unwrap();
        let note = ws.join("note.md");
        fs::write(&note, "x").unwrap();

        let grants = GrantRegistry::default();
        grants.grant_workspace(&ws).unwrap();

        assert!(grants.ensure_writable(&as_str(&note)).is_ok());
        let new_hook = hooks.join("post-commit");
        let other_case = ws.join(".GIT").join("config");
        for path in [&hook, &config, &new_hook, &other_case] {
            let err = grants.ensure_writable(&as_str(path)).unwrap_err();
            assert!(
                err.starts_with("path is inside a .git directory"),
                "{}: {err}",
                path.display()
            );
        }
        // Reading is as it was: the folder was readable before.
        assert!(grants.ensure_readable(&as_str(&config)).is_ok());

        // An export folder is held to the same rule.
        let out = tmp.path().join("out");
        fs::create_dir_all(out.join(".git")).unwrap();
        grants.grant_export_dir(&out).unwrap();
        assert!(grants
            .ensure_writable(&as_str(&out.join("index.html")))
            .is_ok());
        assert!(grants
            .ensure_writable(&as_str(&out.join(".git").join("config")))
            .is_err());

        // An exact-file grant is held to it too: a new window mints one for
        // any readable file, and the settings seed for any entry it names.
        grants.grant_file(&config).unwrap();
        assert!(grants.ensure_readable(&as_str(&config)).is_ok());
        let err = grants.ensure_writable(&as_str(&config)).unwrap_err();
        assert!(err.starts_with("path is inside a .git directory"), "{err}");
        grants
            .grant_export_file(&out.join(".git").join("page.html"))
            .unwrap();
        assert!(grants
            .ensure_writable(&as_str(&out.join(".git").join("page.html")))
            .is_err());
    }

    #[test]
    fn dot_dot_traversal_cannot_escape_a_workspace() {
        let outer = TempDir::new().unwrap();
        let root = outer.path().join("ws");
        fs::create_dir_all(&root).unwrap();
        let secret = outer.path().join("secret.md");
        fs::write(&secret, "x").unwrap();

        let grants = GrantRegistry::default();
        grants.grant_workspace(&root).unwrap();

        let sneaky = root.join("..").join("secret.md");
        assert!(grants.ensure_readable(&as_str(&sneaky)).is_err());
        // `root/sub/../note.md` resolves back inside and is fine.
        fs::create_dir_all(root.join("sub")).unwrap();
        fs::write(root.join("note.md"), "x").unwrap();
        let inside = root.join("sub").join("..").join("note.md");
        assert!(grants.ensure_readable(&as_str(&inside)).is_ok());
    }

    #[test]
    fn missing_tail_with_dot_dot_is_denied() {
        let outer = TempDir::new().unwrap();
        let root = outer.path().join("ws");
        fs::create_dir_all(&root).unwrap();
        let grants = GrantRegistry::default();
        grants.grant_workspace(&root).unwrap();

        // `nope` does not exist, so the lenient fallback must reject the `..`
        // instead of textually appending it.
        let sneaky = root.join("nope").join("..").join("..").join("out.md");
        assert!(grants.ensure_writable(&as_str(&sneaky)).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn symlink_inside_a_workspace_cannot_escape_it() {
        let outer = TempDir::new().unwrap();
        let root = outer.path().join("ws");
        fs::create_dir_all(&root).unwrap();
        let secret = outer.path().join("secret.md");
        fs::write(&secret, "classified").unwrap();
        let link = root.join("innocent.md");
        std::os::unix::fs::symlink(&secret, &link).unwrap();

        let grants = GrantRegistry::default();
        grants.grant_workspace(&root).unwrap();

        assert!(grants.ensure_readable(&as_str(&link)).is_err());
        // A file with a trailing separator does not canonicalize either, and
        // the link still leads to it.
        let trailing = format!("{}/", as_str(&link));
        assert!(grants.ensure_readable(&trailing).is_err());
        assert!(grants.ensure_writable(&trailing).is_err());
    }

    #[cfg(not(windows))]
    #[test]
    fn a_colon_in_a_new_name_is_only_special_on_windows() {
        let tmp = TempDir::new().unwrap();
        let grants = GrantRegistry::default();
        grants.grant_workspace(tmp.path()).unwrap();

        let note = tmp.path().join("Standup 10:30.md");
        assert!(grants.ensure_writable(&as_str(&note)).is_ok());
    }

    #[test]
    fn a_link_to_a_missing_target_is_refused_with_everything_under_it() {
        let outer = TempDir::new().unwrap();
        let root = outer.path().join("ws");
        fs::create_dir_all(&root).unwrap();
        // The target's folder exists, so a write through the link would
        // create the target there, outside the workspace.
        let link = root.join("note.md");
        link_folder(&outer.path().join("planted.md"), &link);
        let chained = root.join("alias.md");
        link_folder(&link, &chained);
        // Refused wherever it leads: nothing here follows a link by hand.
        let inward = root.join("later.md");
        link_folder(&root.join("not-yet.md"), &inward);

        let grants = GrantRegistry::default();
        grants.grant_workspace(&root).unwrap();

        // A trailing separator or `.` makes the OS look through the link.
        let trailing = format!("{}{}", as_str(&link), std::path::MAIN_SEPARATOR);
        for path in [
            link.clone(),
            PathBuf::from(trailing),
            link.join("."),
            link.join("sub"),
            link.join("sub").join("deep.md"),
            chained,
            inward,
        ] {
            assert!(grants.ensure_writable(&as_str(&path)).is_err(), "{path:?}");
            assert!(grants.ensure_readable(&as_str(&path)).is_err(), "{path:?}");
        }
        // A stream of the link is opened through the link.
        #[cfg(windows)]
        assert!(grants
            .ensure_writable(&format!("{}:stream", as_str(&link)))
            .is_err());
        // An export grant minted on the link would let the export write through it.
        assert!(grants.grant_export_file(&link).is_err());
        assert!(grants.grant_export_dir(&link).is_err());
    }

    #[test]
    fn revoked_workspace_is_denied_again() {
        let tmp = TempDir::new().unwrap();
        let file = tmp.path().join("a.md");
        fs::write(&file, "x").unwrap();

        let grants = GrantRegistry::default();
        grants.grant_workspace(tmp.path()).unwrap();
        assert!(grants.ensure_readable(&as_str(&file)).is_ok());

        // A stale grant must not survive on any validation path.
        grants.revoke_workspace(tmp.path());
        assert!(grants.ensure_readable(&as_str(&file)).is_err());
        assert!(grants.ensure_writable(&as_str(&file)).is_err());
        assert!(grants.ensure_watchable(&as_str(&file)).is_err());
        assert!(grants.ensure_workspace(&as_str(tmp.path())).is_err());
    }

    #[test]
    fn export_grants_never_satisfy_workspace_or_watch() {
        let tmp = TempDir::new().unwrap();
        let out = tmp.path().join("site");
        fs::create_dir_all(&out).unwrap();
        let target = tmp.path().join("doc.pdf");

        let grants = GrantRegistry::default();
        grants.grant_export_dir(&out).unwrap();
        grants.grant_export_file(&target).unwrap();

        // Write-only grants must not open the read-side surfaces.
        assert!(grants.ensure_workspace(&as_str(&out)).is_err());
        assert!(grants.ensure_watchable(&as_str(&out)).is_err());
        assert!(grants.ensure_watchable(&as_str(&target)).is_err());
    }

    #[test]
    fn export_dir_missing_tail_with_dot_dot_is_denied() {
        let tmp = TempDir::new().unwrap();
        let out = tmp.path().join("site");

        let grants = GrantRegistry::default();
        grants.grant_export_dir(&out).unwrap();

        // The destination may not exist yet; a crafted tail cannot climb out.
        let sneaky = out.join("nope").join("..").join("..").join("evil.html");
        assert!(grants.ensure_writable(&as_str(&sneaky)).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn junction_inside_a_workspace_cannot_escape_it() {
        let outer = TempDir::new().unwrap();
        let root = outer.path().join("ws");
        let secret_dir = outer.path().join("secret");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&secret_dir).unwrap();
        fs::write(secret_dir.join("secret.md"), "classified").unwrap();

        // Junctions are the Windows escape vector symlinks are on unix.
        let link = root.join("innocent");
        link_folder(&secret_dir, &link);

        let grants = GrantRegistry::default();
        grants.grant_workspace(&root).unwrap();

        assert!(grants
            .ensure_readable(&as_str(&link.join("secret.md")))
            .is_err());
        assert!(grants.ensure_readable(&as_str(&link)).is_err());
        assert!(grants
            .ensure_writable(&as_str(&link.join("planted.md")))
            .is_err());
    }

    #[test]
    fn revoke_tolerates_missing_paths_and_a_poisoned_lock() {
        let tmp = TempDir::new().unwrap();
        let grants = GrantRegistry::default();
        grants.grant_workspace(tmp.path()).unwrap();

        grants.revoke_workspace(&tmp.path().join("never-existed"));
        assert!(grants.ensure_workspace(&as_str(tmp.path())).is_ok());

        // Poison the mutex on purpose: validators must fail closed, not allow.
        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _guard = grants.inner.lock().unwrap();
            panic!("poison");
        }));
        grants.revoke_workspace(tmp.path());
        let err = grants.ensure_readable(&as_str(tmp.path())).unwrap_err();
        assert!(err.contains("Lock error"));
    }

    #[test]
    fn loose_file_grant_is_exact_and_read_write() {
        let tmp = TempDir::new().unwrap();
        let file = tmp.path().join("open.md");
        let sibling = tmp.path().join("sibling.md");
        fs::write(&file, "x").unwrap();
        fs::write(&sibling, "x").unwrap();

        let grants = GrantRegistry::default();
        grants.grant_file(&file).unwrap();

        assert!(grants.ensure_readable(&as_str(&file)).is_ok());
        assert!(grants.ensure_writable(&as_str(&file)).is_ok());
        assert!(grants.ensure_watchable(&as_str(&file)).is_ok());
        assert!(grants.ensure_readable(&as_str(&sibling)).is_err());
        assert!(grants.ensure_writable(&as_str(&sibling)).is_err());
    }

    #[test]
    fn loose_file_grant_admits_the_media_in_its_folder_as_assets_only() {
        let tmp = TempDir::new().unwrap();
        let file = tmp.path().join("open.md");
        let image = tmp.path().join("diagram.SVG");
        let nested = tmp.path().join("media");
        fs::create_dir_all(&nested).unwrap();
        let clip = nested.join("clip.mp4");
        for path in [&file, &image, &clip] {
            fs::write(path, "x").unwrap();
        }

        let grants = GrantRegistry::default();
        assert!(grants.ensure_document_asset(&as_str(&image)).is_err());
        grants.grant_file(&file).unwrap();

        assert!(grants.ensure_document_asset(&as_str(&image)).is_ok());
        assert!(grants.ensure_document_asset(&as_str(&clip)).is_ok());
        // Loadable as an asset, never readable or writable through the commands.
        assert!(grants.ensure_readable(&as_str(&image)).is_err());
        assert!(grants.ensure_writable(&as_str(&clip)).is_err());
    }

    #[test]
    fn document_assets_refuse_all_but_existing_media_inside_the_folder() {
        let tmp = TempDir::new().unwrap();
        let notes = tmp.path().join("notes");
        let elsewhere = tmp.path().join("elsewhere");
        let album = notes.join("album.png");
        fs::create_dir_all(&album).unwrap();
        fs::create_dir_all(&elsewhere).unwrap();
        let file = notes.join("open.md");
        let text = notes.join("secret.txt");
        let other_doc = notes.join("other.md");
        let outside = elsewhere.join("photo.png");
        for path in [&file, &text, &other_doc, &outside] {
            fs::write(path, "x").unwrap();
        }

        let grants = GrantRegistry::default();
        grants.grant_file(&file).unwrap();

        for refused in [
            text,
            other_doc,
            outside,
            notes.join("..").join("elsewhere").join("photo.png"),
            album,
            notes.join("missing.png"),
        ] {
            let err = grants
                .ensure_document_asset(&as_str(&refused))
                .expect_err("must be refused");
            assert!(
                err.starts_with("path is outside the allowed workspaces and files:"),
                "unexpected message for {refused:?}: {err}"
            );
        }
    }

    #[test]
    fn an_export_carries_media_from_a_workspace_or_beside_a_loose_file_only() {
        let tmp = TempDir::new().unwrap();
        let [workspace, notes, outside] = ["workspace", "notes", "outside"].map(|name| {
            let dir = tmp.path().join(name);
            fs::create_dir_all(dir.join("folder.png")).unwrap();
            for file in ["photo.png", "clip.mp4", "open.md", ".env"] {
                fs::write(dir.join(file), "x").unwrap();
            }
            dir
        });
        // A link out of the workspace: a junction on Windows.
        link_folder(&outside, &workspace.join("linked"));

        let grants = GrantRegistry::default();
        grants.grant_workspace(&workspace).unwrap();
        grants.grant_file(&notes.join("open.md")).unwrap();

        for dir in [&workspace, &notes] {
            for media in ["photo.png", "clip.mp4"] {
                let carried = grants.ensure_exportable_media(&as_str(&dir.join(media)));
                assert_eq!(carried.unwrap(), dir.join(media).canonicalize().unwrap());
            }
            for other in ["open.md", ".env", "folder.png", "missing.png"] {
                let refused = grants.ensure_exportable_media(&as_str(&dir.join(other)));
                assert!(refused.is_err(), "{other}");
            }
        }
        for path in [outside.clone(), workspace.join("linked")] {
            let refused = grants.ensure_exportable_media(&as_str(&path.join("photo.png")));
            assert!(refused.is_err(), "{}", path.display());
        }
    }

    #[cfg(unix)]
    #[test]
    fn an_export_judges_a_linked_file_by_where_the_link_leads() {
        let tmp = TempDir::new().unwrap();
        let workspace = tmp.path().join("workspace");
        fs::create_dir_all(workspace.join("sub")).unwrap();
        fs::write(tmp.path().join("photo.png"), "outside").unwrap();
        fs::write(workspace.join("photo.png"), "inside").unwrap();
        fs::write(workspace.join("secret.txt"), "x").unwrap();
        let link = |target: &str, name: &str| {
            let link = workspace.join(name);
            std::os::unix::fs::symlink(target, &link).unwrap();
            as_str(&link)
        };
        let inside = link("photo.png", "inside.png");
        let disguised = link("secret.txt", "disguised.png");
        let outside = link("../photo.png", "outside.png");
        // Two steps: the first names a file beside itself, which is a link too.
        link("../../photo.png", "sub/photo.png");
        let twice = link("photo.png", "sub/twice.png");

        let grants = GrantRegistry::default();
        grants.grant_workspace(&workspace).unwrap();

        // The resolved path is what the caller reads.
        let carried = grants.ensure_exportable_media(&inside).unwrap();
        assert_eq!(fs::read_to_string(&carried).unwrap(), "inside");
        assert!(!is_symlink(&carried));
        for refused in [disguised, outside, twice] {
            assert!(
                grants.ensure_exportable_media(&refused).is_err(),
                "{refused}"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn document_assets_judge_a_symlink_by_its_target() {
        let tmp = TempDir::new().unwrap();
        let notes = tmp.path().join("notes");
        fs::create_dir_all(&notes).unwrap();
        let file = notes.join("open.md");
        let outside = tmp.path().join("photo.png");
        let secret = notes.join("secret.txt");
        for path in [&file, &outside, &secret] {
            fs::write(path, "x").unwrap();
        }
        let escape = notes.join("escape.png");
        let disguise = notes.join("disguise.png");
        std::os::unix::fs::symlink(&outside, &escape).unwrap();
        std::os::unix::fs::symlink(&secret, &disguise).unwrap();

        let grants = GrantRegistry::default();
        grants.grant_file(&file).unwrap();

        assert!(grants.ensure_document_asset(&as_str(&escape)).is_err());
        assert!(grants.ensure_document_asset(&as_str(&disguise)).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn document_assets_refuse_media_behind_a_junction_out_of_the_folder() {
        let tmp = TempDir::new().unwrap();
        let notes = tmp.path().join("notes");
        let elsewhere = tmp.path().join("elsewhere");
        fs::create_dir_all(&notes).unwrap();
        fs::create_dir_all(&elsewhere).unwrap();
        let file = notes.join("open.md");
        fs::write(&file, "x").unwrap();
        fs::write(elsewhere.join("photo.png"), "x").unwrap();
        let link = notes.join("pictures");
        let output = std::process::Command::new("cmd")
            .arg("/C")
            .arg("mklink")
            .arg("/J")
            .arg(&link)
            .arg(&elsewhere)
            .output()
            .unwrap();
        assert!(output.status.success(), "mklink /J failed: {output:?}");

        let grants = GrantRegistry::default();
        grants.grant_file(&file).unwrap();

        assert!(grants
            .ensure_document_asset(&as_str(&link.join("photo.png")))
            .is_err());
    }

    #[test]
    fn a_folder_granted_as_a_file_records_no_document_folder() {
        let tmp = TempDir::new().unwrap();
        let folder = tmp.path().join("album");
        fs::create_dir_all(&folder).unwrap();
        let beside = tmp.path().join("photo.png");
        fs::write(&beside, "x").unwrap();

        let grants = GrantRegistry::default();
        grants.grant_file(&folder).unwrap();

        assert!(grants.ensure_document_asset(&as_str(&beside)).is_err());
    }

    #[test]
    fn a_document_saved_under_a_new_name_is_granted_as_an_opened_one() {
        let tmp = TempDir::new().unwrap();
        let saved = tmp.path().join("test.md");
        let image = tmp.path().join("image.jpg");
        let sibling = tmp.path().join("sibling.md");
        fs::write(&image, "x").unwrap();
        fs::write(&sibling, "x").unwrap();

        let grants = GrantRegistry::default();
        // An export grant on the same path records no folder.
        grants.grant_export_file(&saved).unwrap();
        assert!(grants.ensure_document_asset(&as_str(&image)).is_err());

        grants.grant_document_target(&saved).unwrap();
        fs::write(&saved, "![desc](image.jpg)").unwrap();

        assert!(grants.ensure_readable(&as_str(&saved)).is_ok());
        assert!(grants.ensure_writable(&as_str(&saved)).is_ok());
        assert!(grants.ensure_watchable(&as_str(&saved)).is_ok());
        assert!(grants.ensure_document_asset(&as_str(&image)).is_ok());
        assert!(grants.ensure_readable(&as_str(&image)).is_err());
        assert!(grants.ensure_readable(&as_str(&sibling)).is_err());
    }

    #[test]
    fn a_document_target_that_is_a_folder_a_dangling_link_or_in_git_is_refused() {
        let tmp = TempDir::new().unwrap();
        let notes = tmp.path().join("notes");
        fs::create_dir_all(&notes).unwrap();
        let git = tmp.path().join(".Git");
        fs::create_dir_all(&git).unwrap();
        let image = tmp.path().join("photo.png");
        fs::write(&image, "x").unwrap();
        // A save through it would create the missing target wherever it points.
        let dangling = tmp.path().join("dangling");
        link_folder(&tmp.path().join("gone"), &dangling);

        let grants = GrantRegistry::default();
        for refused in [notes.clone(), dangling, git.join("notes.md")] {
            assert!(
                grants.grant_document_target(&refused).is_err(),
                "{refused:?}"
            );
        }
        // Nothing was recorded for any of them.
        assert!(grants.ensure_document_asset(&as_str(&image)).is_err());
        assert!(grants.ensure_readable(&as_str(&notes)).is_err());
    }

    #[test]
    fn restored_recent_files_record_their_folders() {
        let tmp = TempDir::new().unwrap();
        let file = tmp.path().join("recent.md");
        let image = tmp.path().join("cover.png");
        fs::write(&file, "x").unwrap();
        fs::write(&image, "x").unwrap();
        let raw = serde_json::json!({
            "settings": { "behavior": { "recentFiles": [as_str(&file)] } }
        })
        .to_string();

        let grants = GrantRegistry::default();
        grants.seed_from_settings_json(&raw);

        assert!(grants.ensure_document_asset(&as_str(&image)).is_ok());
    }

    #[test]
    fn export_dir_is_recursively_writable_but_not_readable() {
        let tmp = TempDir::new().unwrap();
        let out = tmp.path().join("site");

        let grants = GrantRegistry::default();
        grants.grant_export_dir(&out).unwrap();

        let nested = out.join("assets").join("img.png");
        assert!(grants.ensure_writable(&as_str(&out)).is_ok());
        assert!(grants.ensure_writable(&as_str(&nested)).is_ok());
        assert!(grants.ensure_readable(&as_str(&out)).is_err());
        assert!(grants.ensure_readable(&as_str(&nested)).is_err());
    }

    #[test]
    fn an_export_dir_inside_the_workspace_is_refused_and_not_granted() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path().join("ws");
        fs::create_dir_all(root.join("sub")).unwrap();
        let workspace = root.canonicalize().unwrap();
        let grants = GrantRegistry::default();

        // Spelled as a dialog returns them, which on Windows is not how the
        // canonical root is spelled: the two share no string prefix there.
        for inside in [
            root.clone(),
            root.join("sub"),
            root.join("new").join("site"),
        ] {
            assert_eq!(
                grants.grant_export_dir_outside(&inside, &workspace),
                Ok(false),
                "{inside:?}"
            );
            let page = inside.join("index.html");
            assert!(grants.ensure_writable(&as_str(&page)).is_err());
        }
    }

    #[test]
    fn an_export_dir_outside_the_workspace_is_granted() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path().join("ws");
        fs::create_dir_all(&root).unwrap();
        let workspace = root.canonicalize().unwrap();
        let grants = GrantRegistry::default();

        // A sibling that only shares the root's name as a prefix is outside it.
        let sibling = tmp.path().join("ws-site");
        assert_eq!(
            grants.grant_export_dir_outside(&sibling, &workspace),
            Ok(true)
        );
        let page = sibling.join("notes").join("a.html");
        assert!(grants.ensure_writable(&as_str(&page)).is_ok());
    }

    #[test]
    fn an_export_dir_is_judged_by_where_a_link_leads() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path().join("ws");
        let elsewhere = tmp.path().join("elsewhere");
        fs::create_dir_all(root.join("sub")).unwrap();
        fs::create_dir_all(&elsewhere).unwrap();
        // The workspace is opened through a link of its own, as `/tmp` is on macOS.
        let opened_as = tmp.path().join("ws-link");
        link_folder(&root, &opened_as);
        let leads_in = tmp.path().join("shortcut");
        link_folder(&root.join("sub"), &leads_in);
        let leads_out = root.join("public");
        link_folder(&elsewhere, &leads_out);

        let grants = GrantRegistry::default();
        let workspace = grants.grant_workspace(&opened_as).unwrap();

        for inside in [leads_in, root.join("sub"), opened_as.join("sub")] {
            assert_eq!(
                grants.grant_export_dir_outside(&inside, &workspace),
                Ok(false),
                "{inside:?}"
            );
        }
        // A site written through this link lands outside the workspace.
        assert_eq!(
            grants.grant_export_dir_outside(&leads_out, &workspace),
            Ok(true)
        );
        // A link to nothing shows nowhere to judge: an error, not a grant.
        let leads_nowhere = tmp.path().join("dangling");
        link_folder(&tmp.path().join("gone"), &leads_nowhere);
        assert!(grants
            .grant_export_dir_outside(&leads_nowhere, &workspace)
            .is_err());
    }

    #[test]
    fn export_file_grant_is_exact_write_only() {
        let tmp = TempDir::new().unwrap();
        let target = tmp.path().join("doc.pdf");
        let sibling = tmp.path().join("other.pdf");

        let grants = GrantRegistry::default();
        grants.grant_export_file(&target).unwrap();

        assert!(grants.ensure_writable(&as_str(&target)).is_ok());
        assert!(grants.ensure_writable(&as_str(&sibling)).is_err());
        assert!(grants.ensure_readable(&as_str(&target)).is_err());
    }

    #[test]
    fn grants_match_regardless_of_path_spelling() {
        // Both sides canonicalize, so the frontend's spelling (no Windows
        // verbatim prefix) still matches.
        let tmp = TempDir::new().unwrap();
        let file = tmp.path().join("a.md");
        fs::write(&file, "x").unwrap();

        let grants = GrantRegistry::default();
        let canonical = grants.grant_workspace(tmp.path()).unwrap();
        assert!(grants.ensure_readable(&as_str(&file)).is_ok());
        assert!(grants.ensure_workspace(&as_str(&canonical)).is_ok());
    }

    #[test]
    fn grant_workspace_requires_an_existing_directory() {
        let tmp = TempDir::new().unwrap();
        let missing = tmp.path().join("not-here");
        let grants = GrantRegistry::default();
        assert!(grants.grant_workspace(&missing).is_err());
        assert!(grants.grant_file(&missing.join("a.md")).is_err());
    }

    #[test]
    fn pending_plugin_dir_is_consumed_once() {
        let grants = GrantRegistry::default();
        assert!(grants.take_pending_plugin_dir().is_none());
        grants.set_pending_plugin_dir(PathBuf::from("/plugins/src"));
        assert_eq!(
            grants.take_pending_plugin_dir(),
            Some(PathBuf::from("/plugins/src"))
        );
        assert!(grants.take_pending_plugin_dir().is_none());
    }

    #[test]
    fn seed_from_settings_json_grants_tabs_and_recent_files() {
        let tmp = TempDir::new().unwrap();
        let ws = tmp.path().join("ws");
        fs::create_dir_all(&ws).unwrap();
        fs::write(ws.join("inner.md"), "x").unwrap();
        let loose = tmp.path().join("loose.md");
        fs::write(&loose, "x").unwrap();
        let recent = tmp.path().join("recent.md");
        fs::write(&recent, "x").unwrap();
        let gone = tmp.path().join("gone.md");

        let raw = serde_json::json!({
            "settings": {
                "behavior": {
                    "openTabs": [
                        { "kind": "folder", "path": ws.to_string_lossy(), "expanded": [] },
                        { "kind": "file", "path": loose.to_string_lossy() },
                        { "kind": "graph", "path": ws.to_string_lossy() },
                        // Degenerate entries: missing path and an unknown kind.
                        { "kind": "file" },
                        { "kind": "hologram", "path": loose.to_string_lossy() },
                    ],
                    "recentFiles": [recent.to_string_lossy(), gone.to_string_lossy(), 42],
                }
            }
        })
        .to_string();

        let grants = GrantRegistry::default();
        let (workspaces, files) = grants.seed_from_settings_json(&raw);
        assert_eq!(workspaces.len(), 2, "folder + graph tabs");
        assert_eq!(files.len(), 2, "loose tab + one surviving recent file");

        assert!(grants
            .ensure_readable(&as_str(&ws.join("inner.md")))
            .is_ok());
        assert!(grants.ensure_readable(&as_str(&loose)).is_ok());
        assert!(grants.ensure_readable(&as_str(&recent)).is_ok());
        assert!(grants.ensure_readable(&as_str(&gone)).is_err());
    }

    fn recent_workspaces_json(entries: serde_json::Value) -> String {
        serde_json::json!({ "settings": { "behavior": { "recentWorkspaces": entries } } })
            .to_string()
    }

    #[test]
    fn seed_recent_workspaces_grants_each_folder_still_there() {
        let tmp = TempDir::new().unwrap();
        let [first, last, gone] = ["first", "last", "gone"].map(|name| tmp.path().join(name));
        fs::create_dir(&first).unwrap();
        fs::create_dir(&last).unwrap();
        let file = tmp.path().join("note.md");
        fs::write(&file, "x").unwrap();
        let raw = recent_workspaces_json(serde_json::json!([
            as_str(&first),
            as_str(&gone),
            42,
            as_str(&file),
            as_str(&last),
        ]));

        let grants = GrantRegistry::default();
        grants.seed_recent_workspaces(&raw);

        assert!(grants.ensure_workspace(&as_str(&first)).is_ok());
        assert!(grants.ensure_workspace(&as_str(&last)).is_ok());
        assert!(grants.ensure_workspace(&as_str(&gone)).is_err());
        assert!(grants.ensure_readable(&as_str(&file)).is_err());
        // Nothing beside or above a listed folder comes with it.
        assert!(grants.ensure_workspace(&as_str(tmp.path())).is_err());

        // A folder that goes away during the session is refused as well.
        fs::remove_dir(&last).unwrap();
        assert!(grants.ensure_workspace(&as_str(&last)).is_err());
    }

    #[test]
    fn seed_recent_workspaces_stops_at_the_cap() {
        let tmp = TempDir::new().unwrap();
        let folders: Vec<String> = (0..=MAX_RECENT_WORKSPACES)
            .map(|n| {
                let folder = tmp.path().join(n.to_string());
                fs::create_dir(&folder).unwrap();
                as_str(&folder)
            })
            .collect();

        let grants = GrantRegistry::default();
        grants.seed_recent_workspaces(&recent_workspaces_json(serde_json::json!(folders)));

        let (over, listed) = folders.split_last().unwrap();
        assert!(listed.iter().all(|f| grants.ensure_workspace(f).is_ok()));
        assert!(grants.ensure_workspace(over).is_err());
    }

    #[test]
    fn seed_recent_workspaces_tolerates_garbage() {
        let grants = GrantRegistry::default();
        for raw in ["", "not json", "{}", &recent_workspaces_json("nope".into())] {
            grants.seed_recent_workspaces(raw);
        }
        assert!(grants.lock().unwrap().workspaces.is_empty());
    }

    #[test]
    fn seed_from_settings_json_tolerates_garbage() {
        let grants = GrantRegistry::default();
        for raw in [
            "",
            "not json",
            "{}",
            r#"{"settings":{}}"#,
            r#"{"settings":{"behavior":{"openTabs":"nope"}}}"#,
        ] {
            let (workspaces, files) = grants.seed_from_settings_json(raw);
            assert!(workspaces.is_empty());
            assert!(files.is_empty());
        }
    }

    #[test]
    fn asset_scope_mirrors_dir_and_file_grants() {
        use tauri::Manager;
        let app = tauri::test::mock_app();

        let dir_grant = TempDir::new().unwrap();
        let nested = dir_grant.path().join("sub");
        fs::create_dir_all(&nested).unwrap();
        let inside = nested.join("img.png");
        fs::write(&inside, "x").unwrap();
        allow_asset_dir(app.handle(), dir_grant.path());
        assert!(app.asset_protocol_scope().is_allowed(&inside));

        let file_grant = TempDir::new().unwrap();
        let file = file_grant.path().join("cover.png");
        let sibling = file_grant.path().join("other.png");
        fs::write(&file, "x").unwrap();
        fs::write(&sibling, "x").unwrap();
        allow_asset_file(app.handle(), &file);
        assert!(app.asset_protocol_scope().is_allowed(&file));
        assert!(!app.asset_protocol_scope().is_allowed(&sibling));
    }

    #[test]
    fn ensure_readable_returns_the_canonical_path() {
        let tmp = TempDir::new().unwrap();
        let file = tmp.path().join("a.md");
        fs::write(&file, "x").unwrap();
        let grants = GrantRegistry::default();
        grants.grant_workspace(tmp.path()).unwrap();

        let resolved = grants.ensure_readable(&as_str(&file)).unwrap();
        assert_eq!(resolved, file.canonicalize().unwrap());
    }
}
