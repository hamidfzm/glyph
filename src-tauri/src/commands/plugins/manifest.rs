// Manifest parsing and validation for installed plugins and packages. The
// manifest is the security boundary: ids double as folder names and `files`
// is the whitelist installs and asset reads are held to, so everything here
// rejects rather than normalizes.

use crate::grants::TRIMMED_BY_WIN32;

#[derive(Debug)]
pub(crate) struct ManifestInfo {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) version: String,
    pub(crate) api_version: String,
    pub(crate) description: Option<String>,
    pub(crate) permissions: Vec<String>,
    pub(crate) sandbox: bool,
    pub(crate) main: String,
    pub(crate) files: Vec<String>,
}

/// Caps for package installs: a plugin is code plus a few data assets
/// (dictionaries, fonts), not an arbitrary archive.
pub(crate) const MAX_PACKAGE_FILES: usize = 256;
pub(crate) const MAX_FILE_BYTES: u64 = 20 * 1024 * 1024;
pub(crate) const MAX_TOTAL_BYTES: u64 = 50 * 1024 * 1024;

/// The file an install writes into a plugin's folder after the plugin's own
/// files, recording where it came from (see `store::write_install_marker`).
/// No manifest may declare it, so a package cannot ship one of its own.
pub(crate) const INSTALL_MARKER: &str = ".glyph-install.json";

/// A declared file path must stay inside the plugin folder on every platform:
/// relative, `/`-separated, no empty/`.`/`..` segments, no drive colons, no
/// segment Windows reads as another, and never the install marker.
pub(crate) fn validate_file_path(path: &str) -> Result<(), String> {
    let ok = !path.is_empty()
        && !path.contains('\\')
        && !path.contains(':')
        && !path.starts_with('/')
        && path.split('/').all(|seg| {
            !seg.is_empty()
                && !seg.ends_with(TRIMMED_BY_WIN32)
                && !seg.eq_ignore_ascii_case(INSTALL_MARKER)
        });
    if ok {
        Ok(())
    } else {
        Err(format!(
            "invalid manifest file path \"{path}\": use relative, '/'-separated paths inside the plugin folder"
        ))
    }
}

/// Optional `files` whitelist; when present it must be an array of valid
/// relative paths that includes the entry file.
pub(crate) fn parse_files(value: &serde_json::Value, main: &str) -> Result<Vec<String>, String> {
    match value.get("files") {
        None => Ok(Vec::new()),
        Some(serde_json::Value::Array(items)) => {
            let files = items
                .iter()
                .map(|v| {
                    let s = v.as_str().ok_or_else(|| {
                        String::from("manifest \"files\" must be an array of strings")
                    })?;
                    validate_file_path(s)?;
                    Ok(s.to_string())
                })
                .collect::<Result<Vec<String>, String>>()?;
            if files.len() > MAX_PACKAGE_FILES {
                return Err(format!(
                    "manifest \"files\" lists more than {MAX_PACKAGE_FILES} entries"
                ));
            }
            if !files.iter().any(|f| f == main) {
                return Err(format!(
                    "manifest \"files\" must include the entry file \"{main}\""
                ));
            }
            Ok(files)
        }
        Some(_) => Err("manifest \"files\" must be an array of strings".into()),
    }
}

/// Optional `permissions` array; when present it must be an array of strings,
/// and a `network:` entry must name a host the sandbox fence can judge.
pub(crate) fn parse_permissions(value: &serde_json::Value) -> Result<Vec<String>, String> {
    match value.get("permissions") {
        None => Ok(Vec::new()),
        Some(serde_json::Value::Array(items)) => items
            .iter()
            .map(|v| {
                let permission = v
                    .as_str()
                    .ok_or("manifest \"permissions\" must be an array of strings")?;
                if let Some(host) = permission.strip_prefix("network:") {
                    validate_network_host(host)?;
                }
                Ok(permission.to_string())
            })
            .collect(),
        Some(_) => Err("manifest \"permissions\" must be an array of strings".into()),
    }
}

/// A `network:` host is lowercase labels of letters, digits and hyphens (an
/// IPv4 literal included), with no empty label and no trailing dot. The
/// webview's own hosts (`asset.localhost`, `ipc.localhost`, anything under
/// `.localhost`) are refused outright: the fence never covers them, so a
/// declaration naming one could only mislead the consent dialog.
fn validate_network_host(host: &str) -> Result<(), String> {
    let well_formed = !host.is_empty()
        && host.split('.').all(|label| {
            !label.is_empty()
                && label
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        });
    if well_formed && !host.ends_with(".localhost") {
        Ok(())
    } else {
        Err(format!(
            "invalid manifest permission \"network:{host}\": name a lowercase host such as api.example.com"
        ))
    }
}

pub(crate) fn required_str(value: &serde_json::Value, key: &str) -> Result<String, String> {
    match value.get(key).and_then(|v| v.as_str()) {
        Some(s) if !s.trim().is_empty() => Ok(s.trim().to_string()),
        _ => Err(format!("manifest.json is missing required field \"{key}\"")),
    }
}

/// Ids of the plugins bundled with the app. The frontend keys settings, grants,
/// and host slots by id, so no installed plugin may take one.
const CORE_PLUGIN_ID_PREFIX: &str = "glyph.core.";

/// The characters any plugin id may use, core ones included: safe as a folder
/// name on every filesystem and as a key in the files the app writes.
pub(crate) fn is_well_formed_id(id: &str) -> bool {
    !id.is_empty()
        && !id.starts_with('.')
        && !id.ends_with('.')
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

/// The plugin id doubles as its folder name, so restrict it to characters that
/// are safe on every filesystem and can never traverse out of the plugins dir.
pub(crate) fn validate_id(id: &str) -> Result<(), String> {
    if id.to_ascii_lowercase().starts_with(CORE_PLUGIN_ID_PREFIX) {
        return Err(format!(
            "invalid plugin id \"{id}\": the \"{CORE_PLUGIN_ID_PREFIX}\" prefix is reserved for core plugins"
        ));
    }
    if is_well_formed_id(id) {
        Ok(())
    } else {
        Err(format!(
            "invalid plugin id \"{id}\": use only letters, digits, '.', '_' and '-', and no '.' at either end"
        ))
    }
}

pub(crate) fn parse_manifest(json: &str) -> Result<ManifestInfo, String> {
    let value: serde_json::Value =
        serde_json::from_str(json).map_err(|e| format!("manifest.json is not valid JSON: {e}"))?;
    let id = required_str(&value, "id")?;
    validate_id(&id)?;
    let main = match value.get("main").and_then(|v| v.as_str()) {
        Some(s) if !s.trim().is_empty() => s.trim().to_string(),
        _ => "main.js".to_string(),
    };
    // The entry must be a plain file name inside the plugin folder: no
    // separators, no leading dot, and none of the drive and stream colons
    // `validate_file_path` refuses (`d:evil.js` joins onto another drive).
    if main.contains('/') || main.starts_with('.') || validate_file_path(&main).is_err() {
        return Err(format!("invalid manifest \"main\": {main}"));
    }
    let files = parse_files(&value, &main)?;
    Ok(ManifestInfo {
        id,
        name: required_str(&value, "name")?,
        version: required_str(&value, "version")?,
        api_version: required_str(&value, "apiVersion")?,
        description: value
            .get("description")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
        permissions: parse_permissions(&value)?,
        // Absent means sandboxed: isolation is the default, and only an
        // explicit `"sandbox": false` opts a plugin into full trust.
        sandbox: match value.get("sandbox") {
            None => true,
            Some(serde_json::Value::Bool(b)) => *b,
            Some(_) => return Err("manifest \"sandbox\" must be a boolean".into()),
        },
        main,
        files,
    })
}

impl ManifestInfo {
    /// The files an install copies: the declared whitelist, or just the entry
    /// for a legacy manifest without `files`.
    pub(crate) fn install_files(&self) -> Vec<String> {
        if self.files.is_empty() {
            vec![self.main.clone()]
        } else {
            self.files.clone()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_manifest_reads_all_fields() {
        let info = parse_manifest(
        r#"{"id":"com.x.demo","name":"Demo","version":"2.1.0","apiVersion":"^1.0.0","description":"d","main":"index.js"}"#,
    )
    .unwrap();
        assert_eq!(info.id, "com.x.demo");
        assert_eq!(info.name, "Demo");
        assert_eq!(info.version, "2.1.0");
        assert_eq!(info.api_version, "^1.0.0");
        assert_eq!(info.description.as_deref(), Some("d"));
        assert_eq!(info.main, "index.js");
    }

    #[test]
    fn parse_manifest_defaults_main_to_main_js() {
        let info = parse_manifest(
            r#"{"id":"com.x.demo","name":"Demo","version":"1.0.0","apiVersion":"^1.0.0"}"#,
        )
        .unwrap();
        assert_eq!(info.main, "main.js");
    }

    #[test]
    fn parse_manifest_rejects_missing_required_fields() {
        for json in [
            r#"{}"#,
            r#"{"id":"a"}"#,
            r#"{"id":"a","name":"n"}"#,
            r#"{"id":"a","name":"n","version":"1.0.0"}"#,
            r#"{"id":"  ","name":"n","version":"1.0.0","apiVersion":"^1.0.0"}"#,
        ] {
            assert!(parse_manifest(json).is_err(), "should reject: {json}");
        }
    }

    #[test]
    fn parse_manifest_rejects_unsafe_ids_and_entries() {
        let with_id = |id: &str| {
            format!(r#"{{"id":"{id}","name":"n","version":"1.0.0","apiVersion":"^1.0.0"}}"#)
        };
        // The last opens the folder of `ok.id` on Windows.
        for id in ["../evil", "a/b", "a\\b", ".hidden", "spa ce", "ok.id."] {
            assert!(
                parse_manifest(&with_id(id)).is_err(),
                "should reject id {id}"
            );
        }
        for id in ["glyph.core.d2", "Glyph.Core.mine"] {
            let err = parse_manifest(&with_id(id)).unwrap_err();
            assert!(err.contains("reserved for core plugins"), "{err}");
        }
        // Only the exact prefix is reserved, not every id mentioning core.
        assert!(parse_manifest(&with_id("glyph.corelike")).is_ok());
        let bad_main =
            r#"{"id":"ok.id","name":"n","version":"1.0.0","apiVersion":"^1.0.0","main":"../x.js"}"#;
        assert!(parse_manifest(bad_main).is_err());
    }

    #[test]
    fn parse_manifest_rejects_invalid_json() {
        assert!(parse_manifest("not json").is_err());
    }

    #[test]
    fn parse_manifest_rejects_backslash_in_main() {
        let json = r#"{"id":"ok.id","name":"n","version":"1.0.0","apiVersion":"^1.0.0","main":"sub\\x.js"}"#;
        assert!(parse_manifest(json).is_err());
    }

    /// On Windows `dest.join("d:evil.js")` lands on drive D, outside the
    /// plugins folder; a colon also names an alternate stream there.
    #[test]
    fn parse_manifest_rejects_a_drive_or_stream_colon_in_main() {
        for main in ["d:evil.js", "C:main.js", "x:", "main.js:stream"] {
            let json = format!(
                r#"{{"id":"ok.id","name":"n","version":"1.0.0","apiVersion":"^1.0.0","main":"{main}"}}"#
            );
            let err = parse_manifest(&json).unwrap_err();
            assert!(err.contains("invalid manifest \"main\""), "{main}: {err}");
        }
    }

    #[test]
    fn parse_manifest_rejects_a_files_list_over_the_cap() {
        let mut files: Vec<String> = vec![String::from("\"main.js\"")];
        files.extend((0..MAX_PACKAGE_FILES).map(|i| format!("\"a{i}.txt\"")));
        let json = format!(
            r#"{{"id":"a.b","name":"n","version":"1.0.0","apiVersion":"0.16.0","files":[{}]}}"#,
            files.join(",")
        );
        let result = parse_manifest(&json);
        assert!(result.is_err(), "must reject a files list over the cap");
    }

    #[test]
    fn parse_manifest_validates_the_files_whitelist() {
        let with_files = |files: &str| {
            format!(
                r#"{{"id":"a.b","name":"n","version":"1.0.0","apiVersion":"0.16.0","files":{files}}}"#
            )
        };
        let ok = parse_manifest(&with_files(r#"["main.js","assets/fa.dic"]"#)).unwrap();
        assert_eq!(ok.files, ["main.js", "assets/fa.dic"]);
        assert_eq!(ok.install_files(), ok.files);

        // Legacy manifest: no files -> install just the entry.
        let legacy =
            parse_manifest(r#"{"id":"a.b","name":"n","version":"1.0.0","apiVersion":"0.16.0"}"#)
                .unwrap();
        assert_eq!(legacy.install_files(), ["main.js"]);

        for bad in [
            r#"["assets/fa.dic"]"#,                   // must include main
            r#"["main.js","../escape"]"#,             // traversal
            r#"["main.js","/abs"]"#,                  // absolute
            r#"["main.js","a\\b"]"#,                  // backslash
            r#"["main.js","c:evil"]"#,                // drive colon
            r#"["main.js",""]"#,                      // empty
            r#"["main.js","a//b"]"#,                  // empty segment
            r#"["main.js","./x"]"#,                   // dot segment
            r#"["main.js",".glyph-install.json"]"#,   // the install marker
            r#"["main.js","a/.GLYPH-INSTALL.json"]"#, // in any case or folder
            r#"["main.js",".glyph-install.json."]"#,  // or as Windows opens it
            r#"["main.js","a./x"]"#,                  // trimmed by Windows
            r#"["main.js","a /x"]"#,                  // trimmed by Windows
            r#""main.js""#,                           // not an array
            r#"[1]"#,                                 // not strings
        ] {
            assert!(
                parse_manifest(&with_files(bad)).is_err(),
                "should reject files={bad}"
            );
        }
    }

    #[test]
    fn parse_manifest_reads_sandbox_flag() {
        let with_sandbox = |v: &str| {
            format!(
                r#"{{"id":"a.b","name":"n","version":"1.0.0","apiVersion":"^1.0.0","sandbox":{v}}}"#
            )
        };
        assert!(parse_manifest(&with_sandbox("true")).unwrap().sandbox);
        assert!(!parse_manifest(&with_sandbox("false")).unwrap().sandbox);
        // Absent defaults to sandboxed.
        assert!(
            parse_manifest(r#"{"id":"a.b","name":"n","version":"1.0.0","apiVersion":"^1.0.0"}"#)
                .unwrap()
                .sandbox
        );
        assert!(parse_manifest(&with_sandbox("\"yes\"")).is_err());
    }

    #[test]
    fn parse_manifest_reads_permissions() {
        let info = parse_manifest(
        r#"{"id":"a.b","name":"n","version":"1.0.0","apiVersion":"^1.0.0","permissions":["workspace:read","network:example.com"]}"#,
    )
    .unwrap();
        assert_eq!(info.permissions, ["workspace:read", "network:example.com"]);
    }

    #[test]
    fn parse_manifest_defaults_permissions_to_empty() {
        let info =
            parse_manifest(r#"{"id":"a.b","name":"n","version":"1.0.0","apiVersion":"^1.0.0"}"#)
                .unwrap();
        assert!(info.permissions.is_empty());
    }

    #[test]
    fn parse_manifest_judges_network_hosts() {
        let with_host = |host: &str| {
            format!(
                r#"{{"id":"a.b","name":"n","version":"1.0.0","apiVersion":"^1.0.0","permissions":["network:{host}"]}}"#
            )
        };
        for host in ["api.example.com", "localhost", "127.0.0.1", "my-host.lan"] {
            assert!(parse_manifest(&with_host(host)).is_ok(), "{host}");
        }
        for host in [
            "",
            "example.com.",
            ".example.com",
            "example..com",
            "Example.com",
            "asset.localhost",
            "ipc.localhost",
            "x.y.localhost",
            "example.com/path",
            "example.com:443",
            "[::1]",
            "ex ample.com",
        ] {
            let err = parse_manifest(&with_host(host)).unwrap_err();
            assert!(
                err.contains("invalid manifest permission"),
                "{host:?}: {err}"
            );
        }
        // Other permissions keep their free form.
        let other = r#"{"id":"a.b","name":"n","version":"1.0.0","apiVersion":"^1.0.0","permissions":["workspace:read","whatever"]}"#;
        assert!(parse_manifest(other).is_ok());
    }

    #[test]
    fn parse_manifest_rejects_non_string_permissions() {
        for json in [
            r#"{"id":"a.b","name":"n","version":"1.0.0","apiVersion":"^1.0.0","permissions":"workspace:read"}"#,
            r#"{"id":"a.b","name":"n","version":"1.0.0","apiVersion":"^1.0.0","permissions":[1]}"#,
        ] {
            assert!(parse_manifest(json).is_err(), "should reject: {json}");
        }
    }
}
