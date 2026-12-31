//! Which package manager installed this copy of Glyph, read from what each one
//! leaves on the machine. Anything unrecognized is a direct download.

use std::path::Path;

use super::super::default_app::SNAP_NAME;

/// Declares the channels once, so the tests that must cover every one of them
/// cannot miss a new one.
macro_rules! channels {
    ($($name:ident),+ $(,)?) => {
        #[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
        #[serde(rename_all = "camelCase")]
        pub enum Channel {
            $($name),+
        }

        #[cfg(test)]
        pub(super) const ALL: &[Channel] = &[$(Channel::$name),+];
    };
}

channels! {
    HomebrewCask,
    HomebrewFormula,
    Winget,
    Chocolatey,
    Scoop,
    Snap,
    Aur,
    Ppa,
    Apt,
    Dnf,
    Direct,
}

pub(super) fn detect() -> Channel {
    std::env::current_exe().map_or(Channel::Direct, |exe| {
        detect_on(std::env::consts::OS, &exe, Path::new("/"))
    })
}

fn detect_on(os: &str, exe: &Path, root: &Path) -> Channel {
    match os {
        "windows" => on_windows(exe, install_source(exe).as_deref()),
        "macos" => on_macos(exe, &[&root.join("opt/homebrew"), &root.join("usr/local")]),
        "linux" => on_linux(exe, std::env::var("SNAP_NAME").ok().as_deref(), root),
        _ => Channel::Direct,
    }
}

/// Whether `path` goes through `folder` and then a name `is_child` accepts.
/// Split by hand, so a Windows path reads the same on every platform.
fn goes_through(path: &str, folder: &str, is_child: impl Fn(&str) -> bool) -> bool {
    let path = path.to_lowercase();
    let names: Vec<&str> = path.split(['/', '\\']).collect();
    names
        .windows(2)
        .any(|pair| pair[0] == folder && is_child(pair[1]))
}

/// winget, Chocolatey and a manual download all run the same MSI, so only the
/// folder it was run from tells them apart.
fn on_windows(exe: &Path, install_source: Option<&str>) -> Channel {
    let is_glyph = |name: &str| name == "glyph";
    if goes_through(&exe.to_string_lossy(), "apps", is_glyph) {
        return Channel::Scoop;
    }
    let source = install_source.unwrap_or_default();
    if goes_through(source, "chocolatey", is_glyph) {
        return Channel::Chocolatey;
    }
    // `<temp>\WinGet\hamidfzm.Glyph.<version>\`
    if goes_through(source, "winget", |name| name.starts_with("hamidfzm.glyph.")) {
        return Channel::Winget;
    }
    Channel::Direct
}

/// The folder Windows Installer recorded running the MSI from, for the install
/// `exe` belongs to.
#[cfg(windows)]
fn install_source(exe: &Path) -> Option<String> {
    let uninstall = windows_registry::LOCAL_MACHINE
        .open(r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall")
        .ok()?;
    install_source_in(&uninstall, exe)
}

#[cfg(windows)]
fn install_source_in(uninstall: &windows_registry::Key, exe: &Path) -> Option<String> {
    let installed_in = exe.parent()?.to_str()?;
    uninstall.keys().ok()?.find_map(|name| {
        let entry = uninstall.open(name).ok()?;
        let location = entry.get_string("InstallLocation").ok()?;
        location
            .trim_end_matches('\\')
            .eq_ignore_ascii_case(installed_in)
            .then(|| entry.get_string("InstallSource").ok())?
    })
}

#[cfg(not(windows))]
fn install_source(_exe: &Path) -> Option<String> {
    None
}

/// The cask moves the app out of Homebrew's prefix and leaves its record there.
fn on_macos(exe: &Path, homebrew_prefixes: &[&Path]) -> Channel {
    // Started as `glyph`, macOS names the cask's symlink, not the bundle.
    let exe = std::fs::canonicalize(exe).unwrap_or_else(|_| exe.to_path_buf());
    let in_bundle = goes_through(&exe.to_string_lossy(), "contents", |name| name == "macos");
    let cask_installed = homebrew_prefixes
        .iter()
        .any(|prefix| prefix.join("Caskroom/glyph").is_dir());
    if in_bundle && cask_installed {
        return Channel::HomebrewCask;
    }
    Channel::Direct
}

fn on_linux(exe: &Path, snap_name: Option<&str>, root: &Path) -> Channel {
    if snap_name == Some(SNAP_NAME) {
        return Channel::Snap;
    }
    if goes_through(&exe.to_string_lossy(), "cellar", |name| name == "glyph") {
        return Channel::HomebrewFormula;
    }
    // An upgrade that replaced the binary under the running app marks it so.
    let exe = exe.to_string_lossy();
    let exe = exe.strip_suffix(" (deleted)").unwrap_or(&exe);
    // An AppImage and a development build run from elsewhere.
    if exe != "/usr/bin/glyph" {
        return Channel::Direct;
    }
    if aur_package_installed(root) {
        return Channel::Aur;
    }
    let configured = |dirs: &[&str], repository: &str| {
        dirs.iter()
            .any(|dir| names_repository(&root.join(dir), repository))
    };
    // A .deb or .rpm downloaded by hand belongs to no repository.
    let apt = ["etc/apt", "etc/apt/sources.list.d"];
    // On ppa.launchpadcontent.net, or ppa.launchpad.net in older lines.
    if configured(&apt, "/hamidfzm/glyph/ubuntu") {
        return Channel::Ppa;
    }
    if configured(&apt, "glyph-md.github.io/apt-repo") {
        return Channel::Apt;
    }
    if configured(&["etc/yum.repos.d"], "glyph-md.github.io/rpm-repo") {
        return Channel::Dnf;
    }
    Channel::Direct
}

/// pacman keeps a `<name>-<version>` folder per installed package.
fn aur_package_installed(root: &Path) -> bool {
    let Ok(packages) = std::fs::read_dir(root.join("var/lib/pacman/local")) else {
        return false;
    };
    packages.flatten().any(|package| {
        let name = package.file_name();
        name.to_string_lossy().starts_with("glyph-md-bin-")
    })
}

/// Whether a repository file directly in `dir` turns `repository` on.
fn names_repository(dir: &Path, repository: &str) -> bool {
    let Ok(files) = std::fs::read_dir(dir) else {
        return false;
    };
    files
        .flatten()
        .filter(|file| {
            let path = file.path();
            let extension = path.extension().and_then(|name| name.to_str());
            matches!(extension, Some("list" | "sources" | "repo"))
        })
        .filter_map(|file| std::fs::read_to_string(file.path()).ok())
        .any(|text| enables(&text, repository))
}

/// A distribution upgrade turns third-party repositories off in place, by
/// commenting the line out, `Enabled: no` (apt) or `enabled=0` (dnf).
fn enables(text: &str, repository: &str) -> bool {
    let mut lines = text
        .lines()
        .map(str::trim)
        .filter(|line| !line.starts_with('#'));
    let is_off = |line: &str| {
        let setting = line.to_lowercase().replace([' ', '\t'], "");
        setting == "enabled:no" || setting == "enabled=0"
    };
    !lines.clone().any(is_off) && lines.any(|line| line.contains(repository))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn windows_reads_the_source_of_the_install_the_app_runs_from() {
        let path = format!(r"Software\glyph-test-{}", std::process::id());
        let uninstall = windows_registry::CURRENT_USER.create(&path).unwrap();
        for (name, location, source) in [
            ("other", r"C:\Apps\Other\", r"C:\Temp\other\"),
            (
                "glyph",
                r"C:\Apps\Glyph\",
                r"C:\Temp\chocolatey\glyph\0.29.0\",
            ),
        ] {
            let entry = uninstall.create(name).unwrap();
            entry.set_string("InstallLocation", location).unwrap();
            entry.set_string("InstallSource", source).unwrap();
        }
        let source = |exe: &str| install_source_in(&uninstall, Path::new(exe));
        let installed = source(r"c:\apps\glyph\Glyph.exe");
        let portable = source(r"C:\Downloads\Glyph.exe");
        windows_registry::CURRENT_USER.remove_tree(&path).unwrap();

        assert_eq!(
            installed.as_deref(),
            Some(r"C:\Temp\chocolatey\glyph\0.29.0\")
        );
        assert_eq!(portable, None);
    }

    #[test]
    fn the_frontend_has_a_route_for_every_channel() {
        let routes = include_str!("../../../../src/lib/updateChannels.ts");
        for &channel in ALL {
            let name = serde_json::to_value(channel).unwrap();
            let key = format!("\n  {}: {{", name.as_str().unwrap());
            assert!(routes.contains(&key), "{channel:?} has no route");
        }
    }

    const TEMP: &str = r"C:\Users\Ana Diaz\AppData\Local\Temp";
    const INSTALLED: &str = r"C:\Program Files\Glyph\glyph.exe";

    #[test]
    fn windows_tells_the_installers_of_the_same_msi_apart() {
        let channel = |source: &str| on_windows(Path::new(INSTALLED), Some(source));

        assert_eq!(
            channel(&format!(r"{TEMP}\chocolatey\glyph\0.28.0\")),
            Channel::Chocolatey
        );
        assert_eq!(
            channel(&format!(r"{TEMP}\WinGet\hamidfzm.Glyph.0.29.0\")),
            Channel::Winget
        );
        assert_eq!(channel(r"C:\Users\Ana Diaz\Downloads\"), Channel::Direct);
        // Another package's folder, and a manual download kept beside one.
        assert_eq!(
            channel(&format!(r"{TEMP}\chocolatey\glyphs\1.0\")),
            Channel::Direct
        );
        assert_eq!(channel(&format!(r"{TEMP}\WinGet\")), Channel::Direct);
        assert_eq!(on_windows(Path::new(INSTALLED), None), Channel::Direct);
    }

    #[test]
    fn windows_knows_scoop_by_where_the_app_runs_from() {
        for exe in [
            r"C:\Users\Ana Diaz\scoop\apps\glyph\current\glyph.exe",
            r"D:\Tools\apps\glyph\0.29.0\glyph.exe",
        ] {
            assert_eq!(on_windows(Path::new(exe), None), Channel::Scoop, "{exe}");
        }
    }

    #[test]
    fn a_build_no_package_manager_installed_is_a_direct_download() {
        assert_eq!(install_source(&std::env::current_exe().unwrap()), None);
        assert_eq!(detect(), Channel::Direct);
    }

    #[test]
    fn each_system_is_asked_about_its_own_package_managers() {
        let scoop = Path::new(r"C:\Users\Ana Diaz\scoop\apps\glyph\current\glyph.exe");
        let formula = Path::new("/home/linuxbrew/.linuxbrew/Cellar/glyph/0.29.0/bin/glyph");
        let app = Path::new("/Applications/Glyph.app/Contents/MacOS/Glyph");
        for prefix in ["opt/homebrew", "usr/local"] {
            let root = tempfile::tempdir().unwrap();
            std::fs::create_dir_all(root.path().join(prefix).join("Caskroom/glyph")).unwrap();
            for (os, exe, expected) in [
                ("windows", scoop, Channel::Scoop),
                ("linux", formula, Channel::HomebrewFormula),
                ("macos", app, Channel::HomebrewCask),
                ("macos", formula, Channel::Direct),
                ("freebsd", scoop, Channel::Direct),
                ("freebsd", formula, Channel::Direct),
                ("freebsd", app, Channel::Direct),
            ] {
                assert_eq!(detect_on(os, exe, root.path()), expected, "{os} {exe:?}");
            }
        }
    }

    #[test]
    fn macos_needs_both_the_app_bundle_and_the_cask_record() {
        let root = tempfile::tempdir().unwrap();
        let app = Path::new("/Applications/Glyph.app/Contents/MacOS/Glyph");
        assert_eq!(on_macos(app, &[root.path()]), Channel::Direct);

        // homebrew-core has an unrelated `glyph` formula, which lives here.
        std::fs::create_dir_all(root.path().join("Cellar/glyph")).unwrap();
        assert_eq!(on_macos(app, &[root.path()]), Channel::Direct);

        std::fs::create_dir_all(root.path().join("Caskroom/glyph")).unwrap();
        assert_eq!(on_macos(app, &[root.path()]), Channel::HomebrewCask);
        let development = Path::new("/src/glyph/target/debug/glyph");
        assert_eq!(on_macos(development, &[root.path()]), Channel::Direct);
    }

    #[test]
    fn macos_follows_the_command_the_cask_links_to_the_app() {
        let root = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(root.path().join("Caskroom/glyph")).unwrap();
        let macos = root.path().join("Applications/Glyph.app/Contents/MacOS");
        std::fs::create_dir_all(&macos).unwrap();
        let app = macos.join("Glyph");
        std::fs::write(&app, "").unwrap();
        let command = root.path().join("glyph");
        #[cfg(unix)]
        std::os::unix::fs::symlink(&app, &command).unwrap();
        #[cfg(windows)]
        std::os::windows::fs::symlink_file(&app, &command).unwrap();

        assert_eq!(on_macos(&command, &[root.path()]), Channel::HomebrewCask);
    }

    fn linux_with(files: &[(&str, &str)], exe: &str) -> Channel {
        let root = tempfile::tempdir().unwrap();
        for (path, text) in files {
            let path = root.path().join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }
        on_linux(Path::new(exe), None, root.path())
    }

    const PPA: (&str, &str) = (
        "etc/apt/sources.list.d/hamidfzm-ubuntu-glyph-noble.sources",
        "Types: deb\nURIs: https://ppa.launchpadcontent.net/hamidfzm/glyph/ubuntu/\nSuites: noble\n",
    );

    #[test]
    fn linux_reads_the_package_manager_from_its_own_records() {
        let apt = "deb [signed-by=/usr/share/keyrings/glyph.gpg] https://glyph-md.github.io/apt-repo stable main";
        let dnf = "[glyph]\nbaseurl=https://glyph-md.github.io/rpm-repo\nenabled=1\n";
        for (file, expected) in [
            (PPA, Channel::Ppa),
            (
                (
                    "etc/apt/sources.list.d/hamidfzm-ubuntu-glyph-jammy.list",
                    "deb http://ppa.launchpad.net/hamidfzm/glyph/ubuntu jammy main",
                ),
                Channel::Ppa,
            ),
            (("etc/apt/sources.list.d/glyph.list", apt), Channel::Apt),
            (("etc/apt/sources.list", apt), Channel::Apt),
            (("etc/yum.repos.d/glyph.repo", dnf), Channel::Dnf),
            (
                ("var/lib/pacman/local/glyph-md-bin-0.29.0-1/desc", ""),
                Channel::Aur,
            ),
        ] {
            assert_eq!(linux_with(&[file], "/usr/bin/glyph"), expected, "{file:?}");
        }
        // After `apt install` replaced the binary this session is running.
        assert_eq!(linux_with(&[PPA], "/usr/bin/glyph (deleted)"), Channel::Ppa);
    }

    #[test]
    fn linux_ignores_a_repository_that_is_turned_off() {
        for file in [
            (
                "etc/apt/sources.list.d/glyph.list",
                "# deb https://glyph-md.github.io/apt-repo stable main # disabled on upgrade",
            ),
            (
                "etc/apt/sources.list.d/glyph.sources",
                "Enabled: no\nURIs: https://glyph-md.github.io/apt-repo\n",
            ),
            (
                "etc/yum.repos.d/glyph.repo",
                "baseurl=https://glyph-md.github.io/rpm-repo\nenabled = 0\n",
            ),
            (
                "etc/apt/sources.list.d/glyph.list.save",
                "deb https://glyph-md.github.io/apt-repo stable main",
            ),
        ] {
            assert_eq!(
                linux_with(&[file], "/usr/bin/glyph"),
                Channel::Direct,
                "{file:?}"
            );
        }
    }

    #[test]
    fn linux_credits_a_repository_only_with_the_binary_it_installs() {
        for exe in [
            "/tmp/.mount_Glyph1a2b/usr/bin/glyph",
            "/home/ana/glyph/src-tauri/target/debug/glyph",
        ] {
            assert_eq!(linux_with(&[PPA], exe), Channel::Direct, "{exe}");
        }
        assert_eq!(linux_with(&[], "/usr/bin/glyph"), Channel::Direct);
        assert_eq!(
            linux_with(
                &[PPA],
                "/home/linuxbrew/.linuxbrew/Cellar/glyph/0.29.0/bin/glyph"
            ),
            Channel::HomebrewFormula
        );
    }

    #[test]
    fn linux_knows_its_own_snap_from_a_snap_that_started_it() {
        let root = tempfile::tempdir().unwrap();
        let snap = Path::new("/snap/glyph/43/usr/bin/glyph");
        assert_eq!(on_linux(snap, Some("glyph"), root.path()), Channel::Snap);
        assert_eq!(
            on_linux(Path::new("/usr/bin/glyph"), Some("code"), root.path()),
            Channel::Direct
        );
    }
}
