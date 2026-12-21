//! Tests that span the entry commands or drive them over IPC.

use super::test_support::{
    app_with_root, create_canvas, create_folder, create_note, delete_path, duplicate_path,
    move_path, rename_path,
};
#[cfg(windows)]
use super::test_support::{junction, listed};
use super::*;
use crate::vault::test_support::link_folder;
use crate::vault::test_support::unique_tmp;
use crate::vault::VaultStore;
use std::fs;
use tauri::async_runtime::block_on;
use tauri::test::mock_app;
use tauri::Manager;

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
    let renamed = block_on(super::rename_path::rename_path(
        note.clone(),
        "y".into(),
        root.clone(),
        true,
        Vec::new(),
        grants.clone(),
        store.clone(),
    ));
    let moved = block_on(super::move_path::move_path(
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
    let renamed = block_on(super::rename_path::rename_path(
        note.clone(),
        "y".into(),
        root.clone(),
        true,
        Vec::new(),
        grants.clone(),
        store.clone(),
    ))
    .unwrap();
    let moved = block_on(super::move_path::move_path(
        note, sub, root, true, grants, store,
    ))
    .unwrap();
    assert!(renamed.new_path.ends_with("y.md"));
    assert_eq!(Path::new(&moved.new_path), dir.join("sub").join("note.md"));
    assert!(dir.join("note.md").is_file());
    assert!(!dir.join("y.md").exists());
    assert!(!dir.join("sub").join("note.md").exists());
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
            super::rename_path::rename_path,
            super::move_path::move_path,
            super::delete_path::delete_path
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
    let refused = |cmd: &str, args: Value| get_ipc_response(&webview, request(cmd, args)).is_err();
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
