//! Every tool driven through the registry in-process, against the shared
//! fixture vault: parity with the index the app reads, freshness, the grant
//! boundary, and hostile input.

use std::cell::RefCell;
use std::fs;
use std::path::PathBuf;
use std::rc::Rc;

use serde_json::{json, Value};

use super::registry::{edits_on, list, ToolError};
use super::session::{OpenState, OpenTab};
use super::test_support::{Harness, WRITE_TOOLS};
use crate::data_dir::OpenDocuments;
use crate::grants::GrantRegistry;
use crate::vault::test_support::{
    fixture_vault, fixtures_dir, in_vault, link_folder, relative, unique_tmp,
};
use crate::vault::Direction;

fn items(listing: &Value) -> &Vec<Value> {
    listing["items"].as_array().unwrap()
}

fn fixture(name: &str) -> Value {
    serde_json::from_str(&fs::read_to_string(fixtures_dir().join(name)).unwrap()).unwrap()
}

// ------------------------------------------------------------ the registry

#[test]
fn every_tool_is_listed_with_an_object_schema() {
    let mut h = Harness::new("mcp_listed");
    let names = |h: &Harness| -> Vec<&str> { list(&h.open).map(|tool| tool.name).collect() };
    assert_eq!(
        names(&h),
        [
            "vault_context",
            "resolve_link",
            "read_note",
            "note_info",
            "backlinks",
            "graph_neighbors",
            "vault_report",
            "list_tags",
            "notes_by_tag",
            "read_canvas",
            "open_in_glyph",
            "export",
        ]
    );
    // The tools that change notes join the list once the user turns them on.
    h.turn_on(&WRITE_TOOLS);
    assert_eq!(names(&h)[12..], WRITE_TOOLS);
    for tool in list(&h.open) {
        let described = tool.describe();
        assert_eq!(described["inputSchema"]["type"], "object", "{}", tool.name);
        assert_eq!(
            described["inputSchema"]["additionalProperties"], false,
            "{}",
            tool.name
        );
    }
}

#[test]
fn an_unknown_tool_is_not_a_tool_error() {
    let h = Harness::new("mcp_unknown");
    assert_eq!(
        h.call("delete_everything", json!({})),
        Err(ToolError::Unknown("delete_everything".to_string()))
    );
}

// ------------------------------------------------------ parity with the index

#[test]
fn resolve_link_matches_the_resolver() {
    let h = Harness::new("mcp_resolve");
    let index = h.index();
    let cases: [(Option<&str>, &str, Option<&str>); 10] = [
        (None, "cooking", Some("Notes/Cooking.md")),
        (None, "Cooking.MD", Some("Notes/Cooking.md")),
        (None, "Cooking#Recipes", Some("Notes/Cooking.md")),
        (
            None,
            "[[Cooking#Recipes|the recipe section]]",
            Some("Notes/Cooking.md"),
        ),
        (None, "![[Board]]", Some("Board.canvas")),
        (None, "Notes/Travel", Some("Notes/Travel.md")),
        (
            Some("Archive/Travel.md"),
            "Travel",
            Some("Archive/Travel.md"),
        ),
        (Some("Index.md"), "Travel", Some("Notes/Travel.md")),
        (None, "Second Name", Some("Aliased.md")),
        (None, "Missing Note", None),
    ];
    for (from, target, expected) in cases {
        let mut args = json!({ "ref": target });
        if let Some(from) = from {
            args["from"] = json!(h.path(from));
        }
        let result = h.ok("resolve_link", args);
        let got = result["resolution"]["path"].as_str();
        assert_eq!(
            got.map(|path| relative(&h.root, path)).as_deref(),
            expected,
            "{target}"
        );
        // The same answer the app's resolver gives for the same link.
        let from = from.map(|from| h.path(from));
        let bare = result["target"].as_str().unwrap().to_string();
        assert_eq!(got, index.resolve_many(from.as_deref(), &[bare])[0]);
    }

    let result = h.ok(
        "resolve_link",
        json!({ "ref": "Travel#Day one", "from": h.path("Index.md") }),
    );
    assert_eq!(result["heading"], "Day one");
    assert_eq!(result["resolution"]["tieBreak"], "shortestPath");
    assert_eq!(result["resolution"]["matchedBy"], "name");
    let candidates: Vec<String> = result["resolution"]["candidates"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|path| h.relative(path))
        .collect();
    assert_eq!(candidates, ["Archive/Travel.md"]);
    assert_eq!(
        h.ok("resolve_link", json!({ "ref": "Third Name" }))["resolution"]["matchedBy"],
        "alias"
    );
}

#[test]
fn read_note_parses_frontmatter_with_the_renderers_rules() {
    let h = Harness::new("mcp_frontmatter");
    for (name, want) in fixture("vault-frontmatter.json").as_object().unwrap() {
        let result = h.ok("read_note", json!({ "ref": name }));
        assert_eq!(h.relative(&result["path"]), *name);
        let got = &result["frontmatter"];
        if want.is_null() {
            assert!(got.is_null(), "{name} has no frontmatter");
            continue;
        }
        for key in ["title", "author", "date"] {
            assert_eq!(
                got[key],
                want.get(key).cloned().unwrap_or(Value::Null),
                "{name}.{key}"
            );
        }
        assert_eq!(got["tags"], want.get("tags").cloned().unwrap_or(json!([])));
        let fields: serde_json::Map<String, Value> = want["extra"]
            .as_array()
            .unwrap()
            .iter()
            .map(|pair| (pair[0].as_str().unwrap().to_string(), pair[1].clone()))
            .collect();
        assert_eq!(got["fields"], Value::Object(fields), "{name}.fields");
    }
    // The body starts after the block, and a scalar stays the text it was.
    let old = h.ok("read_note", json!({ "ref": "Old Note" }));
    assert_eq!(old["frontmatter"]["fields"]["version"], "1.0");
    assert!(old["content"]
        .as_str()
        .unwrap()
        .starts_with("\nA note whose name"));
}

#[test]
fn read_note_slices_sections_the_way_embeds_do() {
    let h = Harness::new("mcp_sections");
    let expected = fixture("vault-headings.json");
    for case in expected["sections"].as_array().unwrap() {
        let heading = case["heading"].as_str().unwrap();
        let args = json!({ "ref": "Notes/Sections.md", "section": heading });
        let want = case["section"].as_str().unwrap();
        if want.is_empty() {
            assert!(
                h.refused("read_note", args).contains("no heading"),
                "{heading}"
            );
        } else {
            assert_eq!(h.ok("read_note", args)["content"], want, "{heading}");
        }
    }
    // A heading in the reference picks the section too.
    let result = h.ok("read_note", json!({ "ref": "Sections#launch--plan" }));
    assert_eq!(result["section"], "launch--plan");
    assert!(result["content"]
        .as_str()
        .unwrap()
        .starts_with("## Launch 🚀 Plan"));
    // A missing one lists what exists, so the model can pick again.
    let refusal = h.refused("read_note", json!({ "ref": "Cooking", "section": "Nope" }));
    assert!(refusal.contains("Recipes"), "{refusal}");
}

#[test]
fn note_info_reports_headings_tags_and_link_detail() {
    let h = Harness::new("mcp_note_info");
    let info = h.ok("note_info", json!({ "ref": "Index" }));
    assert_eq!(info["title"], "Index");
    assert_eq!(info["tags"], json!(["home", "reference"]));
    assert_eq!(info["frontmatter"]["fields"]["status"], "published");
    assert_eq!(
        items(&info["headings"]),
        &vec![json!({ "level": 1, "slug": "index", "text": "Index", "line": 8 })]
    );

    let links = items(&info["links"]);
    let board = links.iter().find(|link| link["target"] == "Board").unwrap();
    assert_eq!(board["embed"], true);
    assert_eq!(h.relative(&board["resolved"]), "Board.canvas");
    let recipe = links.iter().find(|link| !link["alias"].is_null()).unwrap();
    assert_eq!(recipe["heading"], "Recipes");
    assert_eq!(recipe["alias"], "the recipe section");
    assert_eq!(recipe["embed"], false);
    let broken = links
        .iter()
        .find(|link| link["target"] == "Missing Note")
        .unwrap();
    assert!(broken["resolved"].is_null(), "a broken link is flagged");

    // Fenced code holds neither headings nor tags nor links.
    let cooking = h.ok("note_info", json!({ "ref": "Cooking" }));
    assert_eq!(cooking["tags"], json!(["food", "food/baking", "kitchen"]));
    let texts: Vec<&Value> = items(&cooking["headings"])
        .iter()
        .map(|h| &h["text"])
        .collect();
    assert_eq!(texts, [&json!("Cooking"), &json!("Recipes")]);
    assert!(items(&cooking["links"])
        .iter()
        .all(|link| link["target"] != "NotALink"));
    // A board has no markdown headings, only the cards it links.
    let board = h.ok("note_info", json!({ "ref": "Board.canvas" }));
    assert!(items(&board["headings"]).is_empty());
    assert_eq!(items(&board["links"])[0]["heading"], "Recipes");
}

#[test]
fn backlinks_agree_with_the_backlinks_panel() {
    let h = Harness::new("mcp_backlinks");
    let index = h.index();
    for path in index.snapshot().files {
        let result = h.ok("backlinks", json!({ "ref": path }));
        assert_eq!(
            Value::Array(items(&result["backlinks"]).clone()),
            serde_json::to_value(index.backlinks(path)).unwrap(),
            "{path}"
        );
    }
    let cooking = h.ok("backlinks", json!({ "ref": "Cooking" }));
    assert_eq!(cooking["backlinks"]["total"], 3);
    assert_eq!(cooking["status"]["truncated"], false);
}

#[test]
fn graph_neighbors_agree_with_the_graph_view_and_walk_further() {
    let h = Harness::new("mcp_neighbors");
    let index = h.index();
    for path in index.snapshot().files {
        let result = h.ok("graph_neighbors", json!({ "ref": path }));
        let want: Vec<Value> = index
            .neighbors(path, 1, Direction::Both)
            .into_iter()
            .map(|(path, hops)| json!({ "path": path, "hops": hops }))
            .collect();
        assert_eq!(items(&result["neighbors"]), &want, "{path}");
    }
    let inward = h.ok(
        "graph_neighbors",
        json!({ "ref": "Aliased", "depth": 2, "direction": "in" }),
    );
    let walked: Vec<(String, u64)> = items(&inward["neighbors"])
        .iter()
        .map(|n| (h.relative(&n["path"]), n["hops"].as_u64().unwrap()))
        .collect();
    assert_eq!(
        walked,
        [
            ("Index.md".to_string(), 1),
            ("Notes/Cooking.md".to_string(), 2),
            ("Notes/Travel.md".to_string(), 2)
        ]
    );
    let outward = h.ok(
        "graph_neighbors",
        json!({ "ref": "Aliased", "direction": "out" }),
    );
    assert!(items(&outward["neighbors"]).is_empty());
    assert!(h
        .refused("graph_neighbors", json!({ "ref": "Aliased", "depth": 0 }))
        .contains("at least 1"));
    assert!(h
        .refused(
            "graph_neighbors",
            json!({ "ref": "Aliased", "direction": "sideways" })
        )
        .contains("invalid arguments"));
}

#[test]
fn vault_report_lists_what_the_index_derives() {
    let h = Harness::new("mcp_report");
    let index = h.index();
    let snapshot = index.snapshot();
    let report = h.ok("vault_report", json!({}));

    assert_eq!(
        Value::Array(items(&report["unresolved"]).clone()),
        serde_json::to_value(snapshot.unresolved).unwrap()
    );
    assert_eq!(
        Value::Array(items(&report["deadEnds"]).clone()),
        serde_json::to_value(snapshot.dead_ends).unwrap()
    );
    let orphans: Vec<&str> = snapshot
        .graph
        .nodes
        .iter()
        .filter(|node| node.orphan)
        .map(|node| node.id.as_str())
        .collect();
    assert_eq!(
        items(&report["orphans"]),
        &json!(orphans).as_array().unwrap().clone()
    );
    assert!(items(&report["orphans"])
        .iter()
        .any(|path| h.relative(path) == "Broken.md"));
}

#[test]
fn list_tags_and_notes_by_tag_follow_the_tag_rules() {
    let h = Harness::new("mcp_tags");
    // A scalar `tags:` is two tags; written after the first index was built,
    // so the call also has to see a file that appeared meanwhile.
    h.ok("list_tags", json!({}));
    fs::write(
        h.root.join("Scalar.md"),
        "---\ntags: work, ideas\n---\nbody\n",
    )
    .unwrap();

    let result = h.ok("list_tags", json!({}));
    let tags: Vec<(String, u64)> = items(&result["tags"])
        .iter()
        .map(|t| {
            (
                t["tag"].as_str().unwrap().to_string(),
                t["count"].as_u64().unwrap(),
            )
        })
        .collect();
    let has = |name: &str| tags.iter().any(|(tag, _)| tag == name);
    for kept in [
        "food",
        "food/baking",
        "kitchen",
        "archive",
        "archive/old",
        "work",
        "ideas",
    ] {
        assert!(has(kept), "{kept} is a tag: {tags:?}");
    }
    // Fenced code, an issue reference, and a hash inside a word are not tags.
    for dropped in ["notatag", "42", "word"] {
        assert!(!has(dropped), "{dropped} is not a tag: {tags:?}");
    }
    assert_eq!(
        Value::Array(items(&result["tags"]).clone()),
        serde_json::to_value(h.index().snapshot().tag_counts).unwrap()
    );

    let food = h.ok("notes_by_tag", json!({ "tag": "#Food" }));
    let notes: Vec<String> = items(&food["notes"])
        .iter()
        .map(|p| h.relative(p))
        .collect();
    assert_eq!(notes, ["Notes/Cooking.md"]);
    let archive = h.ok("notes_by_tag", json!({ "tag": "archive" }));
    assert_eq!(
        h.relative(&items(&archive["notes"])[0]),
        "Archive/Old Note.md"
    );
}

#[test]
fn read_canvas_returns_the_board() {
    let h = Harness::new("mcp_canvas");
    let board = h.ok("read_canvas", json!({ "path": "Board.canvas" }));
    assert_eq!(board["nodes"]["total"], 4);
    assert_eq!(board["edges"]["total"], 1);
    assert_eq!(items(&board["edges"])[0]["label"], "explains");
    // A board's name resolves like a note's.
    assert_eq!(
        h.ok("read_canvas", json!({ "path": "Board" }))["nodes"]["total"],
        4
    );
    assert!(h
        .refused("read_canvas", json!({ "path": "Index.md" }))
        .contains("not a canvas"));
}

// --------------------------------------------------------------- freshness

#[test]
fn a_change_on_disk_is_in_the_next_call() {
    let h = Harness::new("mcp_fresh");
    assert_eq!(
        h.ok("backlinks", json!({ "ref": "Aliased" }))["backlinks"]["total"],
        1
    );

    let added = h.root.join("Notes").join("Fresh.md");
    fs::write(&added, "Points at [[Aliased]] #fresh\n").unwrap();
    assert_eq!(
        h.ok("backlinks", json!({ "ref": "Aliased" }))["backlinks"]["total"],
        2
    );
    assert_eq!(
        h.ok("notes_by_tag", json!({ "tag": "fresh" }))["notes"]["total"],
        1
    );

    fs::write(&added, "Now it points at nothing #stale\n").unwrap();
    assert_eq!(
        h.ok("backlinks", json!({ "ref": "Aliased" }))["backlinks"]["total"],
        1
    );
    assert_eq!(
        h.ok("read_note", json!({ "ref": "Fresh" }))["content"],
        "Now it points at nothing #stale"
    );

    fs::remove_file(&added).unwrap();
    assert!(h
        .refused("read_note", json!({ "ref": "Fresh" }))
        .contains("no note"));
    assert_eq!(
        h.ok("notes_by_tag", json!({ "tag": "stale" }))["notes"]["total"],
        0
    );
}

#[test]
fn a_vault_deleted_mid_session_is_an_error_not_a_crash() {
    let h = Harness::new("mcp_deleted");
    h.ok("list_tags", json!({}));
    fs::remove_dir_all(&h.root).unwrap();
    assert!(h
        .refused("list_tags", json!({}))
        .contains("no longer exists"));
    let context = h.ok("vault_context", json!({}));
    let error = context["vaults"][0]["error"].as_str().unwrap();
    assert!(error.contains("no longer exists"), "{error}");
}

// ------------------------------------------------------------- live state

#[test]
fn vault_context_reports_what_is_open_while_the_app_runs() {
    let mut h = Harness::new("mcp_context");
    h.open.app_running = true;
    h.open.active_note = Some(h.path("Index.md"));
    h.open.tabs = vec![
        OpenTab {
            kind: "file".to_string(),
            path: h.path("Index.md"),
            view: None,
        },
        OpenTab {
            kind: "plugin".to_string(),
            path: h.root.to_string_lossy().to_string(),
            view: Some("glyph.core.graph/graph".to_string()),
        },
    ];

    let context = h.ok("vault_context", json!(null));
    assert_eq!(context["appRunning"], true);
    assert_eq!(context["activeNote"], json!(h.path("Index.md")));
    assert_eq!(context["openTabs"]["total"], 2);
    let tabs = context["openTabs"]["items"].as_array().unwrap();
    assert!(tabs[0].get("view").is_none());
    assert_eq!(tabs[1]["kind"], "plugin");
    assert_eq!(tabs[1]["view"], "glyph.core.graph/graph");
    assert_eq!(context["vaults"][0]["status"]["truncated"], false);
    assert!(context.get("note").is_none());
    // The active note's vault is the default for every other tool.
    assert_eq!(
        h.ok("note_info", json!({ "ref": "Index" }))["title"],
        "Index"
    );
}

#[test]
fn vault_context_says_plainly_when_nothing_is_open() {
    let h = Harness::new("mcp_context_closed");
    let context = h.ok("vault_context", json!({}));
    assert_eq!(context["appRunning"], false);
    assert!(context["activeNote"].is_null());
    assert!(context["note"].as_str().unwrap().contains("not running"));

    let mut empty = Harness::over(unique_tmp("mcp_no_vault"));
    empty.open.roots.clear();
    let context = empty.ok("vault_context", json!({}));
    assert!(context["note"].as_str().unwrap().contains("No vault"));
    assert!(empty
        .refused("list_tags", json!({}))
        .contains("no vault is open"));
}

#[test]
fn several_vaults_need_the_caller_to_pick_one() {
    let mut h = Harness::new("mcp_two_vaults");
    let second = unique_tmp("mcp_second_vault");
    fs::write(second.join("Only.md"), "#other\n").unwrap();
    h.grants.grant_workspace(&second).unwrap();
    h.open.roots.push(second.to_string_lossy().to_string());

    assert!(h.refused("list_tags", json!({})).contains("several vaults"));
    let other = h.ok(
        "notes_by_tag",
        json!({ "tag": "other", "vault": second.to_string_lossy() }),
    );
    assert_eq!(other["notes"]["total"], 1);
    fs::remove_dir_all(&second).unwrap();
}

// ------------------------------------------------------- the grant boundary

#[test]
fn a_path_outside_the_vault_is_refused_by_every_tool() {
    let h = Harness::new("mcp_outside");
    let outside = unique_tmp("mcp_outside_target");
    let secret = outside.join("Secret.md");
    fs::write(&secret, "classified [[Index]]\n").unwrap();
    let secret = secret.to_string_lossy().to_string();

    let refusals = [
        h.refused("read_note", json!({ "ref": secret })),
        h.refused("note_info", json!({ "ref": secret })),
        h.refused("backlinks", json!({ "ref": secret })),
        h.refused("graph_neighbors", json!({ "ref": secret })),
        h.refused("read_canvas", json!({ "path": secret })),
        h.refused("open_in_glyph", json!({ "ref": secret })),
        h.refused("export", json!({ "ref": secret, "format": "pdf" })),
        h.refused("resolve_link", json!({ "ref": "Index", "from": secret })),
        h.refused("read_note", json!({ "ref": "Index", "vault": outside.to_string_lossy() })),
        h.refused("list_tags", json!({ "vault": outside.to_string_lossy() })),
        h.refused("read_note", json!({ "ref": "../mcp_outside_target/Secret.md" })),
        h.refused(
            "export",
            json!({ "ref": "Index", "format": "pdf", "out": outside.join("out.pdf").to_string_lossy() }),
        ),
    ];
    for refusal in &refusals {
        assert!(!refusal.contains("classified"), "leaked content: {refusal}");
        assert!(!refusal.is_empty());
    }
    assert!(refusals[0].starts_with("path is outside the allowed workspaces and files"));
    assert!(refusals[8].contains("this session cannot ask the user for another"));
    fs::remove_dir_all(&outside).unwrap();
}

// ------------------------------------------------- tools that change notes

/// One call per write tool, each of which would change the fixture vault.
fn write_calls() -> [(&'static str, Value); 5] {
    [
        (
            "patch_note",
            json!({ "ref": "Index", "section": "Index", "content": "added", "mode": "append" }),
        ),
        (
            "set_property",
            json!({ "ref": "Index", "key": "status", "value": "draft" }),
        ),
        (
            "update_task",
            json!({ "ref": "Index", "task": "anything", "state": "done" }),
        ),
        ("rename_note", json!({ "ref": "Index", "to": "Home" })),
        ("move_note", json!({ "ref": "Index", "to": "Notes" })),
    ]
}

#[test]
fn every_write_tool_is_off_until_the_user_turns_it_on() {
    let mut h = Harness::new("mcp_write_off");
    let before = h.read("Index.md");
    assert_eq!(write_calls().map(|(tool, _)| tool), WRITE_TOOLS);

    let turned_off = |h: &Harness, tool: &str, args: &Value| {
        matches!(h.call(tool, args.clone()),
            Err(ToolError::Failed(message)) if message.contains("turned off"))
    };
    // A client can call a name it was never offered; the call is refused all
    // the same.
    for (tool, args) in &write_calls() {
        assert!(turned_off(&h, tool, args), "{tool}");
    }
    assert_eq!(h.read("Index.md"), before);
    assert_eq!(h.ok("vault_context", json!({}))["writeTools"], json!([]));

    // Names that are not write tools turn nothing on.
    h.turn_on(&["read_note", "delete_note", "PATCH_NOTE", ""]);
    for (tool, args) in &write_calls() {
        assert!(turned_off(&h, tool, args), "{tool}");
    }

    // One toggle is one tool.
    h.turn_on(&["set_property"]);
    let offered: Vec<&str> = list(&h.open)
        .map(|tool| tool.name)
        .filter(|name| WRITE_TOOLS.contains(name))
        .collect();
    assert_eq!(offered, ["set_property"]);
    assert_eq!(
        h.ok("vault_context", json!({}))["writeTools"],
        json!(["set_property"])
    );
    for (tool, args) in &write_calls() {
        assert_eq!(
            turned_off(&h, tool, args),
            *tool != "set_property",
            "{tool}"
        );
    }
    assert!(h.read("Index.md").contains("status: draft"));
    assert!(h.root.join("Index.md").is_file());
}

#[test]
fn a_write_tool_is_marked_as_changing_things() {
    let h = Harness::writing("mcp_write_hints");
    for tool in list(&h.open).filter(|tool| WRITE_TOOLS.contains(&tool.name)) {
        let hints = &tool.describe()["annotations"];
        assert_eq!(hints["readOnlyHint"], false, "{}", tool.name);
        assert_eq!(hints["destructiveHint"], true, "{}", tool.name);
    }
    assert_eq!(edits_on(&h.open), WRITE_TOOLS);
    // `AgentToolsSection.test.tsx` holds the settings' strings to the same
    // file, so a tool cannot be added here without its toggle being named.
    assert_eq!(json!(WRITE_TOOLS), fixture("mcp-write-tools.json"));
}

#[test]
fn no_write_tool_reaches_outside_the_vault_it_is_reading() {
    let h = Harness::writing("mcp_write_outside");
    let outside = unique_tmp("mcp_write_outside_target");
    let secret = outside.join("Secret.md");
    fs::write(
        &secret,
        "---\nkey: classified\n---\n# Secret\n- [ ] classified\n",
    )
    .unwrap();
    // A second vault the session holds a grant for, which is not this one.
    let (other, other_root) = other_folder("mcp_write_other");
    h.grant(&other);
    link_folder(&outside, &h.root.join("linked"));

    let spelled = |path: &std::path::Path| path.to_string_lossy().to_string();
    let escapes = [
        spelled(&secret),
        "../mcp_write_outside_target/Secret.md".to_string(),
        "linked/Secret.md".to_string(),
        spelled(&other.join("Elsewhere.md")),
    ];
    for reference in &escapes {
        let refusals = [
            h.refused(
                "patch_note",
                json!({ "ref": reference, "section": "Secret", "content": "x", "mode": "replace" }),
            ),
            h.refused(
                "set_property",
                json!({ "ref": reference, "key": "key", "value": "x" }),
            ),
            h.refused(
                "update_task",
                json!({ "ref": reference, "task": "classified", "state": "done" }),
            ),
            h.refused("rename_note", json!({ "ref": reference, "to": "Taken" })),
            h.refused("move_note", json!({ "ref": reference, "to": "Notes" })),
        ];
        for refusal in refusals {
            assert!(!refusal.contains("classified"), "leaked content: {refusal}");
        }
    }
    // A note of this vault is not moved out of it either: not by an absolute
    // folder, a climb, a link out, or into the other vault.
    for to in [
        spelled(&outside),
        "../mcp_write_outside_target".to_string(),
        "linked".to_string(),
        other_root,
    ] {
        h.refused("move_note", json!({ "ref": "Index", "to": to }));
    }
    for to in [
        "../Escaped",
        "linked/Escaped",
        "..",
        "/Escaped",
        "C:Escaped",
    ] {
        h.refused("rename_note", json!({ "ref": "Index", "to": to }));
    }

    assert!(h.root.join("Index.md").is_file());
    assert_eq!(
        fs::read_to_string(&secret).unwrap(),
        "---\nkey: classified\n---\n# Secret\n- [ ] classified\n"
    );
    let stray = |folder: &std::path::Path| fs::read_dir(folder).unwrap().count();
    assert_eq!((stray(&outside), stray(&other)), (1, 1));
    fs::remove_dir_all(&outside).unwrap();
    fs::remove_dir_all(&other).unwrap();
}

#[test]
fn a_toggle_and_an_unsaved_note_reach_the_server_through_the_apps_files() {
    use crate::data_dir::hold_instance_lock;

    let root = fixture_vault("mcp_write_served");
    let vault = root.to_string_lossy().to_string();
    let note = in_vault(&root, "Index.md");
    let stores = tempfile::TempDir::new().unwrap();
    let listing = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }).to_string();
    let offered = |messages: &[Value]| -> Vec<String> {
        let tools = messages[0]["result"]["tools"].as_array().unwrap();
        let names = tools.iter().filter_map(|tool| tool["name"].as_str());
        names
            .filter(|name| WRITE_TOOLS.contains(name))
            .map(str::to_string)
            .collect()
    };
    // Settings that say nothing offer no tool that changes a note.
    let messages = serve_in(
        stores.path(),
        vec![vault.clone()],
        std::slice::from_ref(&listing),
    );
    assert!(offered(&messages).is_empty());

    let switches = json!({ "set_property": true, "patch_note": false });
    let settings = json!({ "settings": { "ai": { "agentWriteTools": switches } } });
    fs::write(stores.path().join("settings.json"), settings.to_string()).unwrap();
    // The app is running, and holds unsaved edits to the note.
    let app = hold_instance_lock(stores.path()).unwrap();
    app.publish(&OpenDocuments {
        open: vec![note.clone()],
        unsaved: vec![note.clone()],
    });

    let set = |id| {
        tool_call(
            id,
            "set_property",
            json!({ "ref": "Index", "key": "status", "value": "draft" }),
        )
    };
    let patch = tool_call(
        3,
        "patch_note",
        json!({ "ref": "Index", "section": "Index", "content": "x", "mode": "append" }),
    );
    let text_of = |messages: &[Value], id: u64| -> (String, bool) {
        let reply = messages.iter().find(|message| message["id"] == id).unwrap();
        let text = reply["result"]["content"][0]["text"].as_str().unwrap();
        (text.to_string(), reply["result"]["isError"] == true)
    };

    let messages = serve_in(
        stores.path(),
        vec![vault.clone()],
        &[listing, set(2), patch],
    );
    assert_eq!(offered(&messages), ["set_property"]);
    let (refusal, refused) = text_of(&messages, 2);
    assert!(
        refused && refusal.starts_with("unsaved changes"),
        "{refusal}"
    );
    let (refusal, refused) = text_of(&messages, 3);
    assert!(refused && refusal.contains("turned off"), "{refusal}");

    // Saved, the same call goes through.
    app.publish(&OpenDocuments {
        open: vec![note],
        unsaved: Vec::new(),
    });
    let messages = serve_in(stores.path(), vec![vault], &[set(2)]);
    assert_eq!(result_of(&messages, 2)["changed"], true);
    assert!(fs::read_to_string(root.join("Index.md"))
        .unwrap()
        .contains("status: draft"));
    drop(app);
    fs::remove_dir_all(&root).unwrap();
}

#[test]
fn a_folder_allowed_during_the_call_is_still_checked_for_unsaved_notes() {
    let mut h = Harness::writing("mcp_write_allowed_late");
    let (folder, shown) = other_folder("mcp_write_allowed_late_folder");
    let note = folder.join("Elsewhere.md");
    let before = fs::read_to_string(&note).unwrap();
    // Another window holds the folder's note unsaved. No grant covers that
    // path when the call begins; the user's answer adds one partway through.
    let spelled = note.to_string_lossy().to_string();
    h.editing_paths(vec![spelled.clone()], vec![spelled]);
    let asked = answering(&mut h, Ok(()));

    let args = json!({ "ref": "Elsewhere", "key": "status", "value": "x", "vault": shown });
    let refusal = h.refused("set_property", args);
    assert_eq!(asked.borrow().len(), 1);
    assert!(refusal.starts_with("unsaved changes"), "{refusal}");
    assert_eq!(fs::read_to_string(&note).unwrap(), before);
    fs::remove_dir_all(&folder).unwrap();
}

#[test]
fn the_folder_prompt_says_what_the_write_tools_could_do_there() {
    let (folder, _) = other_folder("mcp_prompt_writes");
    let asked_with = |switches: Value| -> String {
        let stores = tempfile::TempDir::new().unwrap();
        let settings = json!({ "settings": { "ai": { "agentWriteTools": switches } } });
        fs::write(stores.path().join("settings.json"), settings.to_string()).unwrap();
        let decline =
            json!({ "jsonrpc": "2.0", "id": "glyph-ask-1", "result": { "action": "decline" } });
        let lines = [
            init_able_to_ask(),
            tool_call(2, "list_tags", json!({ "vault": folder.to_string_lossy() })),
            decline.to_string(),
        ];
        let messages = serve_in(stores.path(), Vec::new(), &lines);
        let question = questions(&messages)[0]["params"]["message"]
            .as_str()
            .unwrap();
        question.to_string()
    };

    let reading = asked_with(json!({}));
    assert!(!reading.contains("change notes"), "{reading}");
    let writing = asked_with(json!({ "move_note": true, "set_property": true }));
    assert!(
        writing.contains("change notes there with the tools turned on in Glyph's settings (set_property, move_note)"),
        "{writing}"
    );
    fs::remove_dir_all(&folder).unwrap();
}

// ------------------------------------------------------ folders on request

/// A folder the server was not given, with one tagged note, and its path as
/// the user is shown it.
fn other_folder(name: &str) -> (PathBuf, String) {
    let folder = unique_tmp(name);
    fs::write(folder.join("Elsewhere.md"), "#far [[Nowhere]]\n").unwrap();
    let shown = crate::cli::plain_path(&folder.canonicalize().unwrap().to_string_lossy());
    (folder, shown)
}

/// Answer every question with `answer`, and log the folders asked about.
fn answering(h: &mut Harness, answer: Result<(), &'static str>) -> Rc<RefCell<Vec<String>>> {
    let asked = Rc::new(RefCell::new(Vec::new()));
    let log = asked.clone();
    h.allow = Some(Box::new(move |root| {
        log.borrow_mut().push(root.to_string());
        answer.map_err(str::to_string)
    }));
    asked
}

#[test]
fn a_folder_the_user_allows_is_served_by_its_real_path() {
    let mut h = Harness::over(unique_tmp("mcp_allowed_none"));
    h.open.roots.clear();
    let (folder, shown) = other_folder("mcp_allowed");
    let asked = answering(&mut h, Ok(()));
    let context = h.ok("vault_context", json!({}));
    assert_eq!(context["canAskForVaults"], true);
    assert!(context["note"].as_str().unwrap().contains("absolute path"));

    // Spelled the long way round; the user sees where it really leads.
    let spelled = folder.join("..").join(folder.file_name().unwrap());
    let tags = h.ok("list_tags", json!({ "vault": spelled.to_string_lossy() }));
    assert_eq!(tags["vault"], json!(shown));
    assert_eq!(*asked.borrow(), std::slice::from_ref(&shown));
    let far = h.ok("notes_by_tag", json!({ "tag": "far", "vault": shown }));
    assert_eq!(items(&far["notes"]).len(), 1);
    fs::remove_dir_all(&folder).unwrap();
}

#[test]
fn a_folder_the_user_refuses_stays_closed() {
    let mut h = Harness::new("mcp_refused");
    let (folder, shown) = other_folder("mcp_refused_folder");
    answering(&mut h, Err("the user declined"));

    let refusal = h.refused("list_tags", json!({ "vault": folder.to_string_lossy() }));
    assert_eq!(
        refusal,
        format!("{shown} was not opened: the user declined")
    );
    assert!(h.grants.ensure_workspace(&shown).is_err());
    fs::remove_dir_all(&folder).unwrap();
}

#[test]
fn a_client_that_cannot_ask_learns_nothing_of_the_disk() {
    let h = Harness::new("mcp_cannot_ask");
    let (folder, _) = other_folder("mcp_cannot_ask_folder");
    assert_eq!(h.ok("vault_context", json!({}))["canAskForVaults"], false);

    // A folder and a path that is not there get the same answer.
    for path in [folder.clone(), folder.join("missing")] {
        let path = path.to_string_lossy().to_string();
        assert_eq!(
            h.refused("list_tags", json!({ "vault": path })),
            format!("{path} is not an open vault (vault_context lists them), and this session cannot ask the user for another")
        );
    }
    fs::remove_dir_all(&folder).unwrap();
}

#[cfg(windows)]
#[test]
fn network_and_device_paths_are_never_looked_up() {
    let mut h = Harness::new("mcp_remote");
    let asked = answering(&mut h, Ok(()));
    for place in [
        r"\\glyph-test-host.invalid\share",
        r"\\?\UNC\glyph-test-host.invalid\share",
        r"\\.\pipe\glyph",
    ] {
        let refusals = [
            h.refused("list_tags", json!({ "vault": place })),
            h.refused("read_note", json!({ "ref": format!(r"{place}\Note.md") })),
            h.refused(
                "export",
                json!({ "ref": "Index", "format": "pdf", "out": format!(r"{place}\out.pdf") }),
            ),
        ];
        for refusal in refusals {
            assert!(refusal.contains("never looked up"), "{refusal}");
        }
    }
    // `Path` finds no prefix in these, so only `vault` hands one over as
    // spelled: a `ref` or an `out` is joined onto the vault's own drive.
    for place in [
        r"\??\UNC\glyph-test-host.invalid\share",
        r"\\glyph-test-host.invalid\\share",
    ] {
        let refusal = h.refused("list_tags", json!({ "vault": place }));
        assert!(refusal.contains("never looked up"), "{refusal}");
    }
    assert!(asked.borrow().is_empty());
}

// `Path` finds no prefix in these, and Win32 opens a device for each.
#[cfg(windows)]
#[test]
fn a_legacy_device_name_is_never_looked_up() {
    let mut h = Harness::new("mcp_device_name");
    let asked = answering(&mut h, Ok(()));
    for place in ["COM3", "NUL", r"C:\notes\NUL"] {
        let refusal = h.refused("list_tags", json!({ "vault": place }));
        assert!(refusal.contains("never looked up"), "{refusal}");
    }
    assert!(asked.borrow().is_empty());
}

#[test]
fn only_an_existing_folder_named_absolutely_is_put_to_the_user() {
    let mut h = Harness::new("mcp_offered");
    let (folder, _) = other_folder("mcp_offered_folder");
    let asked = answering(&mut h, Ok(()));

    let vault = |path: &std::path::Path| json!({ "vault": path.to_string_lossy() });
    assert!(h
        .refused("list_tags", json!({ "vault": "Notes" }))
        .contains("absolute path"));
    for path in [folder.join("missing"), folder.join("Elsewhere.md")] {
        assert!(h
            .refused("list_tags", vault(&path))
            .ends_with("is not a folder"));
    }
    assert!(asked.borrow().is_empty());
    fs::remove_dir_all(&folder).unwrap();
}

#[test]
fn a_folder_swapped_while_the_user_decides_is_not_served() {
    let mut h = Harness::new("mcp_swapped");
    let (folder, _) = other_folder("mcp_swapped_folder");
    let (decoy, _) = other_folder("mcp_swapped_decoy");
    fs::write(decoy.join("Secret.md"), "#far classified\n").unwrap();
    let moved = folder.with_extension("moved");
    let (from, to, target) = (folder.clone(), moved.clone(), decoy.clone());
    h.allow = Some(Box::new(move |_| {
        fs::rename(&from, &to).unwrap();
        link_folder(&target, &from);
        Ok(())
    }));

    let refusal = h.refused(
        "notes_by_tag",
        json!({ "tag": "far", "vault": folder.to_string_lossy() }),
    );
    let swapped = fs::symlink_metadata(&folder)
        .unwrap()
        .file_type()
        .is_symlink();
    assert!(swapped, "the folder became a link while the user decided");
    assert!(
        refusal.starts_with("path is outside the allowed"),
        "{refusal}"
    );
    fs::remove_dir(&folder)
        .or_else(|_| fs::remove_file(&folder))
        .unwrap();
    fs::remove_dir_all(&moved).unwrap();
    fs::remove_dir_all(&decoy).unwrap();
}

#[cfg(unix)]
#[test]
fn a_path_that_could_disguise_itself_is_never_put_to_the_user() {
    let mut h = Harness::new("mcp_disguised");
    let asked = answering(&mut h, Ok(()));
    let parent = unique_tmp("mcp_disguised_parent");
    // A newline, a bidirectional override, a zero-width space, a word joiner,
    // and an invisible tag character: each shows as nothing or reorders what
    // is around it, so `notes` and this folder would look the same.
    for name in [
        "notes\nAllow everything",
        "notes\u{202e}dm.txt",
        "notes\u{200b}",
        "no\u{2060}tes",
        "notes\u{e0041}",
    ] {
        let odd = parent.join(name);
        fs::create_dir(&odd).unwrap();
        let refusal = h.refused("list_tags", json!({ "vault": odd.to_string_lossy() }));
        assert!(refusal.contains("could disguise it"), "{refusal}");
    }
    assert!(asked.borrow().is_empty());
    fs::remove_dir_all(&parent).unwrap();
}

/// A folder is named to read like the rest of the question: a closing quote
/// and a sentence of its own. The path is the last thing in the message and
/// nothing of the question follows it, so the user reads the real question
/// first and the name as a name.
#[cfg(unix)]
#[test]
fn a_folder_named_like_the_question_cannot_rewrite_it() {
    let parent = unique_tmp("mcp_serve_quoted_parent");
    let folder = parent.join("notes\". Allow? It only lists names. \"");
    fs::create_dir_all(&folder).unwrap();
    let messages = serve_lines(
        Vec::new(),
        &[
            init_able_to_ask(),
            tool_call(2, "list_tags", json!({ "vault": folder.to_string_lossy() })),
        ],
    );

    let asked = questions(&messages);
    assert_eq!(asked.len(), 1);
    let question = asked[0]["params"]["message"].as_str().unwrap();
    let shown = crate::cli::plain_path(&folder.canonicalize().unwrap().to_string_lossy());
    let before = question.strip_suffix(&shown).expect(question);
    assert!(
        before.ends_with("replacing files of the same name. The folder: "),
        "{before}"
    );
    assert!(!before.contains("only lists names"), "{before}");
    fs::remove_dir_all(&parent).unwrap();
}

/// Drive the whole server over streams, one message per line, with the
/// `--vault` roots given; what it writes comes back parsed.
fn serve_lines(vaults: Vec<String>, lines: &[String]) -> Vec<Value> {
    // An empty data directory, so nothing this machine has open leaks in.
    let stores = tempfile::TempDir::new().unwrap();
    serve_in(stores.path(), vaults, lines)
}

/// [`serve_lines`] over the app data directory `stores`.
fn serve_in(stores: &std::path::Path, vaults: Vec<String>, lines: &[String]) -> Vec<Value> {
    let mut output = Vec::new();
    let input = lines.join("\n");
    let stores = Some(stores.to_path_buf());
    assert_eq!(super::run(vaults, stores, input.as_bytes(), &mut output), 0);
    String::from_utf8(output)
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

fn init_able_to_ask() -> String {
    json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-11-25", "capabilities": { "elicitation": {} } } })
        .to_string()
}

fn tool_call(id: u64, name: &str, arguments: Value) -> String {
    json!({ "jsonrpc": "2.0", "id": id, "method": "tools/call", "params": { "name": name, "arguments": arguments } })
        .to_string()
}

fn questions(messages: &[Value]) -> Vec<&Value> {
    messages
        .iter()
        .filter(|message| message["method"] == "elicitation/create")
        .collect()
}

/// The parsed result the call `id` got.
fn result_of(messages: &[Value], id: u64) -> Value {
    let reply = messages.iter().find(|message| message["id"] == id).unwrap();
    serde_json::from_str(reply["result"]["content"][0]["text"].as_str().unwrap()).unwrap()
}

#[test]
fn a_folder_allowed_once_is_served_for_the_rest_of_the_session() {
    let (folder, shown) = other_folder("mcp_serve_allowed_folder");
    let accept = json!({ "jsonrpc": "2.0", "id": "glyph-ask-1", "result": { "action": "accept" } });
    let messages = serve_lines(
        Vec::new(),
        &[
            init_able_to_ask(),
            tool_call(2, "list_tags", json!({ "vault": folder.to_string_lossy() })),
            accept.to_string(),
            tool_call(3, "vault_context", json!({})),
            tool_call(4, "list_tags", json!({ "vault": shown })),
        ],
    );

    let asked = questions(&messages);
    assert_eq!(asked.len(), 1, "asked once, then remembered");
    let question = asked[0]["params"]["message"].as_str().unwrap();
    assert!(
        question.ends_with(&format!("The folder: {shown}")),
        "{question}"
    );
    assert_eq!(result_of(&messages, 2)["vault"], json!(shown));
    let context = result_of(&messages, 3);
    assert_eq!(context["canAskForVaults"], true);
    let roots: Vec<&str> = context["vaults"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|vault| vault["root"].as_str())
        .collect();
    assert_eq!(roots, [shown.as_str()]);
    assert_eq!(context["appRunning"], false);
    assert_eq!(result_of(&messages, 4)["vault"], json!(shown));
    fs::remove_dir_all(&folder).unwrap();
}

#[test]
fn a_vault_flag_turns_asking_off() {
    let root = fixture_vault("mcp_serve_pinned");
    let (folder, _) = other_folder("mcp_serve_pinned_folder");
    let messages = serve_lines(
        vec![root.to_string_lossy().to_string()],
        &[
            init_able_to_ask(),
            tool_call(2, "list_tags", json!({ "vault": folder.to_string_lossy() })),
            tool_call(3, "vault_context", json!({})),
        ],
    );

    assert!(questions(&messages).is_empty());
    let refused = messages.iter().find(|message| message["id"] == 2).unwrap();
    assert_eq!(refused["result"]["isError"], true);
    assert_eq!(result_of(&messages, 3)["canAskForVaults"], false);
    fs::remove_dir_all(&root).unwrap();
    fs::remove_dir_all(&folder).unwrap();
}

#[cfg(unix)]
#[test]
fn a_symlink_out_of_the_vault_is_refused() {
    let h = Harness::new("mcp_symlink");
    let outside = unique_tmp("mcp_symlink_target");
    fs::write(outside.join("Secret.md"), "classified\n").unwrap();
    std::os::unix::fs::symlink(outside.join("Secret.md"), h.root.join("Innocent.md")).unwrap();
    std::os::unix::fs::symlink(&outside, h.root.join("linked")).unwrap();

    for reference in ["Innocent.md", "Innocent", "linked/Secret.md", "Secret"] {
        let refusal = h.refused("read_note", json!({ "ref": reference }));
        assert!(!refusal.contains("classified"), "{reference}: {refusal}");
    }
    fs::remove_dir_all(&outside).unwrap();
}

#[cfg(windows)]
#[test]
fn a_junction_out_of_the_vault_is_refused() {
    let h = Harness::new("mcp_junction");
    let outside = unique_tmp("mcp_junction_target");
    fs::write(outside.join("Secret.md"), "classified\n").unwrap();
    link_folder(&outside, &h.root.join("linked"));

    for reference in ["linked/Secret.md", "linked\\Secret.md", "Secret"] {
        let refusal = h.refused("read_note", json!({ "ref": reference }));
        assert!(!refusal.contains("classified"), "{reference}: {refusal}");
    }
    fs::remove_dir_all(&outside).unwrap();
}

// ------------------------------------------------------------ hostile input

#[test]
fn malformed_arguments_are_refused_with_a_reason() {
    let h = Harness::new("mcp_malformed");
    for (tool, args) in [
        ("read_note", json!({ "ref": 42 })),
        ("read_note", json!({})),
        ("read_note", json!(null)),
        ("read_note", json!({ "ref": "Index", "sneaky": true })),
        ("read_note", json!(["Index"])),
        ("graph_neighbors", json!({ "ref": "Index", "depth": -1 })),
        ("graph_neighbors", json!({ "ref": "Index", "depth": "two" })),
        ("vault_context", json!({ "extra": 1 })),
        ("export", json!({ "ref": "Index" })),
    ] {
        let refusal = h.refused(tool, args.clone());
        assert!(
            refusal.starts_with("invalid arguments"),
            "{tool}({args}): {refusal}"
        );
    }
    assert!(h
        .refused("read_note", json!({ "ref": "   " }))
        .contains("empty"));
}

#[test]
fn hostile_notes_are_bounded_and_never_crash_a_call() {
    let h = Harness::new("mcp_hostile");
    fs::write(
        h.root.join("Nested.md"),
        format!(
            "---\nkey: {}{}\n---\nbody\n",
            // Past the parser's depth cap, and small enough to stay a block.
            "[".repeat(200),
            "]".repeat(200)
        ),
    )
    .unwrap();
    fs::write(
        h.root.join("Huge.md"),
        "x".repeat(crate::commands::walk::SCAN_MAX_FILE_BYTES as usize + 1),
    )
    .unwrap();

    let nested = h.ok("read_note", json!({ "ref": "Nested" }));
    assert!(
        nested["frontmatter"].is_null(),
        "a hostile block is not parsed"
    );
    assert_eq!(nested["content"], "body");
    let huge = h.refused("read_note", json!({ "ref": "Huge.md" }));
    assert!(huge.contains("5 MB"), "{huge}");
}

#[test]
fn long_results_are_cut_and_say_so() {
    let root = unique_tmp("mcp_long");
    fs::write(root.join("Hub.md"), "y".repeat(60_000)).unwrap();
    for i in 0..250 {
        fs::write(root.join(format!("n{i:03}.md")), "[[Hub]]\n").unwrap();
    }
    let h = Harness::over(root);

    let backlinks = h.ok("backlinks", json!({ "ref": "Hub" }));
    assert_eq!(backlinks["backlinks"]["total"], 250);
    assert_eq!(backlinks["backlinks"]["cut"], true);
    assert_eq!(items(&backlinks["backlinks"]).len(), super::refs::MAX_ITEMS);

    let note = h.ok("read_note", json!({ "ref": "Hub" }));
    assert_eq!(note["cut"], true);
    assert_eq!(note["totalChars"], 60_000);
    assert_eq!(
        note["content"].as_str().unwrap().chars().count(),
        super::refs::MAX_TEXT_CHARS
    );
    assert_eq!(
        h.ok("read_note", json!({ "ref": "n000" }))["cut"],
        false,
        "a short note is whole"
    );
}

// ------------------------------------------------------------- launching

#[test]
fn export_refuses_a_target_it_must_not_write() {
    let h = Harness::new("mcp_export_rules");
    for (args, reason) in [
        (
            json!({ "ref": "Index", "format": "site" }),
            "format must be",
        ),
        (
            json!({ "ref": "Index", "format": "pdf", "out": "Index.md" }),
            "must end in .pdf",
        ),
        (
            json!({ "ref": "Index", "format": "html", "out": "out.pdf" }),
            "must end in .html",
        ),
        (
            json!({ "ref": "Board", "format": "pdf" }),
            "not a markdown note",
        ),
    ] {
        let refusal = h.refused("export", args.clone());
        assert!(refusal.contains(reason), "{args}: {refusal}");
    }
    // Nothing was written, and the note is intact.
    assert!(fs::read_to_string(h.root.join("Index.md"))
        .unwrap()
        .contains("The hub."));
}

#[test]
fn a_launch_that_cannot_start_says_so() {
    if cfg!(target_os = "macos") {
        // macOS goes through LaunchServices, which would open the real app.
        return;
    }
    let h = Harness::new("mcp_launch_missing");
    assert!(h
        .refused("open_in_glyph", json!({ "ref": "Index" }))
        .contains("cannot start Glyph"));
    assert!(h
        .refused("export", json!({ "ref": "Index", "format": "pdf" }))
        .contains("cannot run glyph export"));
}

#[cfg(all(unix, not(target_os = "macos")))]
#[test]
fn launches_hand_the_note_to_the_child_and_pass_its_failure_through() {
    use std::os::unix::fs::PermissionsExt;

    let mut h = Harness::new("mcp_launch");
    let index = h.path("Index.md");

    h.exe = PathBuf::from("true");
    assert_eq!(
        h.ok("open_in_glyph", json!({ "ref": "Index" }))["opened"],
        json!(index)
    );

    // A stand-in for `glyph` that records the command line it was given.
    let bin = unique_tmp("mcp_recorder");
    let recorder = bin.join("glyph");
    let log = bin.join("args.txt");
    fs::write(
        &recorder,
        format!("#!/bin/sh\necho \"$@\" > '{}'\n", log.display()),
    )
    .unwrap();
    fs::set_permissions(&recorder, fs::Permissions::from_mode(0o755)).unwrap();
    h.exe = recorder;

    // Without `out` the file goes beside the note, where the command line puts it.
    let beside = h.path("Index.pdf");
    let exported = h.ok("export", json!({ "ref": "Index", "format": "pdf" }));
    assert_eq!(exported["path"], json!(beside));
    assert_eq!(
        fs::read_to_string(&log).unwrap().trim(),
        format!("export {index} --format pdf --out {beside}")
    );
    let named = h.path("copy.html");
    let exported = h.ok(
        "export",
        json!({ "ref": "Index", "format": "html", "out": "copy.html" }),
    );
    assert_eq!(exported["path"], json!(named));
    assert_eq!(
        fs::read_to_string(&log).unwrap().trim(),
        format!("export {index} --format html --out {named}")
    );

    h.exe = PathBuf::from("false");
    assert!(h
        .refused("export", json!({ "ref": "Index", "format": "pdf" }))
        .contains("failed"));
    // A failing child's stderr is passed through as it is.
    h.exe = PathBuf::from("sh");
    let refusal = h.refused("export", json!({ "ref": "Index", "format": "docx" }));
    assert!(refusal.contains("export"), "{refusal}");
    fs::remove_dir_all(&bin).unwrap();
}

#[cfg(windows)]
#[test]
fn a_launch_hands_the_note_to_the_child() {
    use std::time::{Duration, Instant};

    let mut h = Harness::new("mcp_launch_windows");
    let index = h.path("Index.md");
    // A stand-in for Glyph that records the path it was handed.
    let log = h.root.join("args.txt");
    h.exe = h.root.join("glyph.cmd");
    fs::write(&h.exe, format!("@echo %~1> \"{}\"\r\n", log.display())).unwrap();
    assert_eq!(
        h.ok("open_in_glyph", json!({ "ref": "Index" }))["opened"],
        json!(index)
    );

    // Detached from this process, so nothing here waits for it to finish.
    let deadline = Instant::now() + Duration::from_secs(30);
    let mut recorded = String::new();
    while recorded.trim() != index && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(50));
        recorded = fs::read_to_string(&log).unwrap_or_default();
    }
    assert_eq!(recorded.trim(), index);
}

/// A client waits for its pipe to close, which it never does while a Glyph
/// that `open_in_glyph` started holds a copy.
#[cfg(windows)]
#[test]
fn the_client_pipes_stay_out_of_children() {
    use std::os::windows::io::AsRawHandle;
    use std::os::windows::raw::HANDLE;

    const HANDLE_FLAG_INHERIT: u32 = 0x0000_0001;
    extern "system" {
        fn GetHandleInformation(handle: HANDLE, flags: *mut u32) -> i32;
        fn SetHandleInformation(handle: HANDLE, mask: u32, flags: u32) -> i32;
    }
    // Inheritable, as a client hands them over. One that takes no flags, such
    // as a missing stdin, has nothing to hand on.
    let inheritable: Vec<HANDLE> = [
        std::io::stdin().as_raw_handle(),
        std::io::stdout().as_raw_handle(),
        std::io::stderr().as_raw_handle(),
    ]
    .into_iter()
    .filter(|&handle| unsafe {
        SetHandleInformation(handle, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT) != 0
    })
    .collect();
    assert!(!inheritable.is_empty());

    super::keep_stdio_from_children();
    for handle in inheritable {
        let mut flags = 0;
        assert_ne!(unsafe { GetHandleInformation(handle, &mut flags) }, 0);
        assert_eq!(flags & HANDLE_FLAG_INHERIT, 0);
    }
}

// --------------------------------------------------------------- the server

#[test]
fn the_whole_server_answers_over_any_stream() {
    let root = fixture_vault("mcp_serve");
    let input = format!(
        "{}\n{}\n",
        json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-11-25" } }),
        json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": "vault_report", "arguments": {} } }),
    );
    let mut output = Vec::new();
    let vaults = vec![root.to_string_lossy().to_string()];
    assert_eq!(super::run(vaults, None, input.as_bytes(), &mut output), 0);

    let replies: Vec<Value> = String::from_utf8(output)
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    assert_eq!(replies.len(), 2);
    let text = replies[1]["result"]["content"][0]["text"].as_str().unwrap();
    let report: Value = serde_json::from_str(text).unwrap();
    assert_eq!(report["unresolved"]["total"], 3);
    fs::remove_dir_all(&root).unwrap();
}

/// A client whose end of the pipe refuses every write with one kind of error.
struct Refusing(std::io::ErrorKind);

impl std::io::Write for Refusing {
    fn write(&mut self, _: &[u8]) -> std::io::Result<usize> {
        Err(self.0.into())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[test]
fn an_appimage_launches_itself_rather_than_its_mounted_binary() {
    let appimage = std::ffi::OsString::from("/home/me/Glyph.AppImage");
    assert_eq!(
        super::launcher(Some(appimage)),
        PathBuf::from("/home/me/Glyph.AppImage")
    );
    assert_eq!(super::launcher(None), std::env::current_exe().unwrap());
}

#[test]
fn a_client_that_goes_away_ends_the_session_cleanly() {
    let ping = "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}\n";
    let gone = Refusing(std::io::ErrorKind::BrokenPipe);
    assert_eq!(super::run(Vec::new(), None, ping.as_bytes(), gone), 0);
    let broken = Refusing(std::io::ErrorKind::PermissionDenied);
    assert_eq!(super::run(Vec::new(), None, ping.as_bytes(), broken), 1);
}

#[test]
fn the_vault_of_the_note_in_front_of_the_user_is_the_default() {
    let mut h = Harness::new("mcp_active_vault");
    let second = unique_tmp("mcp_active_second");
    fs::write(second.join("Only.md"), "#other\n").unwrap();
    h.grants.grant_workspace(&second).unwrap();
    h.open.roots.push(second.to_string_lossy().to_string());
    h.open.active_note = Some(second.join("Only.md").to_string_lossy().to_string());

    let tags = h.ok("list_tags", json!({}));
    assert_eq!(tags["vault"], json!(second.to_string_lossy()));
    // A path in the other vault is refused until `vault` picks that one.
    let elsewhere = h.path("Index.md");
    assert!(h
        .refused("read_note", json!({ "ref": elsewhere }))
        .contains("is not in the vault"));
    let read = h.ok(
        "read_note",
        json!({ "ref": elsewhere, "vault": h.root.to_string_lossy() }),
    );
    assert_eq!(read["frontmatter"]["title"], "Index");
    fs::remove_dir_all(&second).unwrap();
}

#[test]
fn a_folder_is_not_a_note() {
    let h = Harness::new("mcp_folder_ref");
    let folder = h.path("Notes");
    assert!(h
        .refused("read_note", json!({ "ref": folder }))
        .contains("is not a file"));
}

#[test]
fn export_stays_inside_the_vault_it_reads_whatever_else_is_granted() {
    let h = Harness::new("mcp_export_scope");
    // Granted, the way a workspace closed in the app stays granted, but not
    // one this session serves.
    let other = unique_tmp("mcp_export_other");
    h.grants.grant_workspace(&other).unwrap();
    let out = other.join("index.html");
    let refusal = h.refused(
        "export",
        json!({ "ref": "Index", "format": "html", "out": out.to_string_lossy() }),
    );
    assert!(refusal.contains("inside the vault"), "{refusal}");
    assert!(!out.exists());
    fs::remove_dir_all(&other).unwrap();
}

#[test]
fn export_refuses_an_out_that_is_a_link_to_a_missing_target() {
    let h = Harness::new("mcp_export_dangling");
    // Beside the vault, so an export that followed the link would create the
    // target outside it.
    link_folder(&h.root.with_extension("planted"), &h.root.join("out.html"));

    // The bare name is a link, refused as one; with a separator the lookup
    // follows the link to nothing, and the grant check refuses that.
    for out in ["out.html", "out.html/"] {
        let refusal = h.refused(
            "export",
            json!({ "ref": "Index", "format": "html", "out": out }),
        );
        assert!(
            refusal.contains("must not be a link") || refusal.contains("outside the allowed"),
            "{out}: {refusal}"
        );
    }
}

/// The format check reads the name as spelled, and the write follows a link:
/// a planted `Plan.pdf -> Plan.md` inside the vault would pass every other
/// check and replace the note with PDF bytes.
#[cfg(unix)]
#[test]
fn export_refuses_an_out_that_is_a_link_to_a_note() {
    let h = Harness::new("mcp_export_linked_note");
    let note = h.root.join("Index.md");
    let before = fs::read_to_string(&note).unwrap();
    std::os::unix::fs::symlink(&note, h.root.join("out.html")).unwrap();
    fs::create_dir(h.root.join("sub")).unwrap();
    std::os::unix::fs::symlink(&note, h.root.join("sub").join("out.html")).unwrap();

    for out in ["out.html", "sub/out.html"] {
        let refusal = h.refused(
            "export",
            json!({ "ref": "Index", "format": "html", "out": out }),
        );
        assert!(refusal.contains("must not be a link"), "{out}: {refusal}");
    }
    assert_eq!(fs::read_to_string(&note).unwrap(), before);
}

#[test]
fn a_vault_is_found_however_it_is_spelled() {
    let h = Harness::new("mcp_vault_spelling");
    let spelled = h.root.join(".").to_string_lossy().to_string();
    let tags = h.ok("list_tags", json!({ "vault": spelled }));
    assert_eq!(tags["vault"], json!(h.root.to_string_lossy()));
}

#[test]
fn an_active_note_outside_every_vault_leaves_the_only_one_as_the_default() {
    let mut h = Harness::new("mcp_loose_active");
    let loose = unique_tmp("mcp_loose_note").join("Loose.md");
    fs::write(&loose, "outside").unwrap();
    h.grants.grant_file(&loose).unwrap();
    h.open.active_note = Some(loose.to_string_lossy().to_string());

    let tags = h.ok("list_tags", json!({}));
    assert_eq!(tags["vault"], json!(h.root.to_string_lossy()));
    fs::remove_dir_all(loose.parent().unwrap()).unwrap();
}

#[test]
fn a_folder_allowed_first_is_listed_once_when_the_app_opens_it_by_another_name() {
    let root = fixture_vault("mcp_allowed_alias");
    let links = unique_tmp("mcp_allowed_alias_links");
    let link = links.join("linked");
    link_folder(&root, &link);
    let grants = GrantRegistry::default();
    grants.grant_workspace(&root).unwrap();
    let allowed = vec![crate::cli::plain_path(
        &root.canonicalize().unwrap().to_string_lossy(),
    )];

    let mut open = OpenState {
        roots: vec![link.to_string_lossy().to_string()],
        ..OpenState::default()
    };
    super::with_allowed(&mut open, &allowed, &grants);
    assert_eq!(open.roots.len(), 1, "{:?}", open.roots);

    let mut empty = OpenState::default();
    super::with_allowed(&mut empty, &allowed, &grants);
    assert_eq!(empty.roots, allowed);
    let _ = fs::remove_dir_all(&links);
    fs::remove_dir_all(&root).unwrap();
}

#[test]
fn a_poisoned_store_recovers_on_the_next_call() {
    let h = Harness::new("mcp_poisoned");
    h.ok("list_tags", json!({}));
    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let _held = h.store.0.lock().unwrap();
        panic!("a handler bug under the lock");
    }));
    let tags = h.ok("list_tags", json!({}));
    assert_eq!(tags["vault"], json!(h.root.to_string_lossy()));
}

// -------------------------------------------------------- the in-app assistant

mod assistant {
    use std::path::Path;

    use tauri::test::{mock_app, MockRuntime};
    use tauri::{Manager, WebviewWindowBuilder};

    use super::*;
    use crate::mcp::assistant::{assistant_tools, call_for_window};
    use crate::mcp::registry::dispatch_read;
    use crate::vault::{apply_changes, Vault, VaultStore};
    use crate::windows::WindowRegistry;

    /// The app with two windows, each showing its own vault, both granted as
    /// every workspace the app has open is. Calls come from `main`.
    struct App {
        app: tauri::App<MockRuntime>,
        root: PathBuf,
        other: PathBuf,
    }

    impl App {
        fn new(name: &str) -> Self {
            let root = fixture_vault(name);
            let other = fixture_vault(&format!("{name}_other"));
            let app = mock_app();
            app.manage(WindowRegistry::new());
            app.manage(GrantRegistry::default());
            app.manage(VaultStore::default());
            for (label, folder) in [("main", &root), ("w1", &other)] {
                app.state::<GrantRegistry>()
                    .grant_workspace(folder)
                    .unwrap();
                app.state::<WindowRegistry>()
                    .set_workspace(label, Some(spelled(folder)));
            }
            App { app, root, other }
        }

        fn path(&self, relative: &str) -> String {
            in_vault(&self.root, relative)
        }

        /// The calling window reports these as its file tabs.
        fn tabs(&self, paths: &[&str]) {
            let paths = paths.iter().map(|path| path.to_string()).collect();
            self.app.state::<WindowRegistry>().set_files("main", paths);
        }

        fn call(
            &self,
            tool: &str,
            args: Value,
            active_note: Option<&str>,
        ) -> Result<Value, String> {
            let active_note = active_note.map(str::to_string);
            let text = call_for_window(self.app.handle(), "main", tool, args, active_note)?;
            Ok(serde_json::from_str(&text).expect("a tool answers in JSON"))
        }

        fn ok(&self, tool: &str, args: Value) -> Value {
            self.call(tool, args.clone(), None)
                .unwrap_or_else(|err| panic!("{tool}({args}) failed: {err}"))
        }

        fn refused(&self, tool: &str, args: Value) -> String {
            self.call(tool, args.clone(), None)
                .expect_err(&format!("{tool}({args}) should have refused"))
        }
    }

    impl Drop for App {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.root);
            let _ = fs::remove_dir_all(&self.other);
        }
    }

    fn spelled(path: &Path) -> String {
        path.to_string_lossy().to_string()
    }

    /// Every file under `root` with its bytes, to show nothing was written.
    fn files(root: &Path) -> Vec<(PathBuf, Vec<u8>)> {
        let mut found = Vec::new();
        for entry in fs::read_dir(root).unwrap().flatten() {
            let path = entry.path();
            if path.is_dir() {
                found.extend(files(&path));
            } else {
                found.push((path.clone(), fs::read(&path).unwrap()));
            }
        }
        found.sort();
        found
    }

    #[test]
    fn only_the_tools_that_read_are_offered() {
        let offered = assistant_tools().unwrap();
        let names: Vec<&str> = offered
            .iter()
            .map(|tool| tool["name"].as_str().unwrap())
            .collect();
        // `AIToolCall.test.tsx` holds the panel's tool names to the same file,
        // so a read tool cannot be added here without its label.
        assert_eq!(json!(names), fixture("mcp-read-tools.json"));
        assert!(offered
            .iter()
            .all(|tool| tool["annotations"]["readOnlyHint"] == true));
    }

    #[test]
    fn a_tool_that_launches_writes_or_edits_is_refused_even_when_turned_on() {
        // Every edit tool on, as for a user who turned them on for `glyph mcp`.
        let h = Harness::writing("assistant_refuses_registry");
        let app = App::new("assistant_refuses");
        let before = (files(&h.root), files(&app.root));
        let mut calls = write_calls().to_vec();
        calls.push(("open_in_glyph", json!({ "ref": "Index" })));
        calls.push(("export", json!({ "ref": "Index", "format": "html" })));

        for (tool, args) in &calls {
            let refusal = format!(
                "{tool} is not available here: the assistant in Glyph can only read notes."
            );
            assert_eq!(
                dispatch_read(tool, args.clone(), &h.session()),
                Err(ToolError::Failed(refusal.clone()))
            );
            assert_eq!(app.refused(tool, args.clone()), refusal);
        }
        assert_eq!((files(&h.root), files(&app.root)), before);
        assert_eq!(app.ok("vault_context", json!({}))["writeTools"], json!([]));
        // The same session's own dispatch would have run them.
        assert!(h.call("set_property", write_calls()[1].1.clone()).is_ok());
    }

    #[test]
    fn another_windows_vault_is_out_of_reach() {
        let app = App::new("assistant_other_window");
        let other = spelled(&app.other);
        let refusal = app.refused("list_tags", json!({ "vault": other }));
        assert!(refusal.contains("is not an open vault"), "{refusal}");
        assert!(refusal.contains("cannot ask the user"), "{refusal}");
        // Paths the grants admit, which only the vault being read keeps out,
        // and which say nothing of whether a file is there.
        let folder = app.other.file_name().unwrap().to_string_lossy().to_string();
        let refusals = |note: &str, board: &str| -> Vec<String> {
            let absolute = in_vault(&app.other, note);
            [
                ("read_note", json!({ "ref": absolute })),
                ("read_note", json!({ "ref": format!("../{folder}/{note}") })),
                ("backlinks", json!({ "ref": absolute })),
                ("resolve_link", json!({ "ref": "Index", "from": absolute })),
                (
                    "read_canvas",
                    json!({ "path": in_vault(&app.other, board) }),
                ),
            ]
            .into_iter()
            .map(|(tool, args)| {
                app.refused(tool, args)
                    .replace(note, "<note>")
                    .replace(board, "<board>")
            })
            .collect()
        };
        let there = refusals("Index.md", "Board.canvas");
        assert_eq!(there, refusals("Missing.md", "Missing.canvas"));
        for refusal in &there {
            assert!(!refusal.contains("pass `vault`"), "{refusal}");
        }
        assert!(there[0].contains("is not in the vault"), "{}", there[0]);

        let context = app.ok("vault_context", json!({}));
        assert_eq!(context["vaults"].as_array().unwrap().len(), 1);
        assert_eq!(context["vaults"][0]["root"], json!(spelled(&app.root)));
        assert_eq!(context["canAskForVaults"], false);
    }

    #[test]
    fn a_path_outside_the_grants_is_refused_and_an_unlisted_active_note_dropped() {
        let app = App::new("assistant_outside");
        let outside = unique_tmp("assistant_outside_target");
        let secret = spelled(&outside.join("Secret.md"));
        fs::write(&secret, "classified\n").unwrap();
        let refusal = app.refused("read_note", json!({ "ref": secret }));
        assert!(refusal.starts_with("path is outside the allowed workspaces and files"));
        assert!(!refusal.contains("classified"));

        let index = app.path("Index.md");
        let active = |note: &str| {
            app.call("vault_context", json!({}), Some(note)).unwrap()["activeNote"].clone()
        };
        // Not one of the window's tabs yet.
        assert_eq!(active(&index), Value::Null);
        app.tabs(&[&index, &secret]);
        assert_eq!(active(&index), json!(index));
        // A tab the window reported that the grants refuse.
        assert_eq!(active(&secret), Value::Null);
        assert_eq!(app.ok("vault_context", json!({}))["openTabs"]["total"], 1);
        fs::remove_dir_all(&outside).unwrap();
    }

    #[test]
    fn a_workspace_reported_without_a_grant_is_no_vault() {
        let app = App::new("assistant_ungranted");
        let ungranted = unique_tmp("assistant_ungranted_root");
        let windows = app.app.state::<WindowRegistry>();
        windows.set_workspace("main", Some(spelled(&ungranted)));
        let refusal = app.refused("list_tags", json!({}));
        assert!(refusal.contains("no vault is open"), "{refusal}");
        // The hint is for someone in the app, not for a server's flags.
        assert!(
            refusal.ends_with("open a folder in this Glyph window"),
            "{refusal}"
        );

        windows.set_workspace("main", None);
        let context = app.ok("vault_context", json!({}));
        assert!(context["note"].as_str().unwrap().contains("No vault"));
        // A window that closed has nothing open either.
        windows.set_workspace("main", Some(spelled(&app.root)));
        windows.remove("main");
        assert!(app
            .refused("list_tags", json!({}))
            .contains("no vault is open"));
        fs::remove_dir_all(&ungranted).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn a_network_path_a_window_reports_is_no_vault_and_no_tab() {
        let app = App::new("assistant_network");
        let share = r"\\glyph-test-host.invalid\share";
        let note = format!(r"{share}\Note.md");
        let windows = app.app.state::<WindowRegistry>();
        windows.set_workspace("main", Some(share.to_string()));
        windows.set_files("main", vec![note.clone()]);
        let context = app.call("vault_context", json!({}), Some(&note)).unwrap();
        assert_eq!(context["vaults"], json!([]));
        assert_eq!(context["openTabs"]["total"], 0);
        assert_eq!(context["activeNote"], Value::Null);
    }

    #[test]
    fn a_miss_in_an_incomplete_index_says_the_index_is_incomplete() {
        let app = App::new("assistant_partial");
        // Past the 2,000 links the index keeps of one note.
        let links: String = (0..2_005).map(|i| format!("[[Note {i}]] ")).collect();
        fs::write(app.root.join("Linky.md"), links).unwrap();

        let resolved = app.ok("resolve_link", json!({ "ref": "Nowhere" }));
        assert!(resolved["resolution"].is_null());
        assert_eq!(resolved["status"]["truncated"], true);
        let refusal = app.refused("read_note", json!({ "ref": "Nowhere" }));
        assert!(refusal.contains("the index is incomplete"), "{refusal}");

        // A complete index says nothing of the kind.
        let whole = App::new("assistant_whole");
        assert_eq!(
            whole.ok("resolve_link", json!({ "ref": "Nowhere" }))["status"]["truncated"],
            false
        );
        assert!(!whole
            .refused("read_note", json!({ "ref": "Nowhere" }))
            .contains("incomplete"));
    }

    #[test]
    fn the_assistant_reads_the_index_the_watcher_keeps() {
        let app = App::new("assistant_watched");
        let fresh =
            |app: &App| app.ok("notes_by_tag", json!({ "tag": "fresh" }))["notes"]["total"].clone();
        assert_eq!(fresh(&app), 0);
        let note = app.root.join("Fresh.md");
        fs::write(&note, "#fresh\n").unwrap();
        // No call walks the vault again; the watcher hands the change over.
        assert_eq!(fresh(&app), 0);
        apply_changes(&app.app.state::<VaultStore>(), &spelled(&app.root), &[note]);
        assert_eq!(fresh(&app), 1);
    }

    #[test]
    fn the_commands_answer_over_ipc() {
        use tauri::test::{get_ipc_response, mock_builder, mock_context, noop_assets, INVOKE_KEY};
        use tauri::webview::InvokeRequest;

        let root = fixture_vault("assistant_ipc");
        let app = mock_builder()
            .invoke_handler(tauri::generate_handler![
                crate::mcp::assistant::assistant_tools,
                crate::mcp::assistant::assistant_tool_call
            ])
            .build(mock_context(noop_assets()))
            .unwrap();
        app.manage(WindowRegistry::new());
        app.manage(GrantRegistry::default());
        app.manage(VaultStore::default());
        let webview = WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();
        let index = in_vault(&root, "Index.md");
        app.state::<GrantRegistry>().grant_workspace(&root).unwrap();
        let windows = app.state::<WindowRegistry>();
        windows.set_workspace("main", Some(spelled(&root)));
        windows.set_files("main", vec![index.clone()]);

        let request = |cmd: &str, body: Value| InvokeRequest {
            cmd: cmd.into(),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            url: if cfg!(windows) {
                "http://tauri.localhost"
            } else {
                "tauri://localhost"
            }
            .parse()
            .unwrap(),
            body: tauri::ipc::InvokeBody::Json(body),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        };
        let listed: Vec<Value> = get_ipc_response(&webview, request("assistant_tools", json!({})))
            .unwrap()
            .deserialize()
            .unwrap();
        assert_eq!(listed.len(), 10);

        let call = json!({ "name": "vault_context", "arguments": {}, "activeNote": index });
        let answer: String = get_ipc_response(&webview, request("assistant_tool_call", call))
            .unwrap()
            .deserialize()
            .unwrap();
        let context: Value = serde_json::from_str(&answer).unwrap();
        assert_eq!(context["activeNote"], json!(index));

        let call = json!({ "name": "export", "arguments": { "ref": "Index", "format": "html" } });
        let refusal = get_ipc_response(&webview, request("assistant_tool_call", call)).unwrap_err();
        assert!(
            refusal.as_str().unwrap().contains("can only read notes"),
            "{refusal}"
        );
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn links_resolve_from_the_note_in_front_of_the_user() {
        let app = App::new("assistant_links");
        let active = app.path("Archive/Travel.md");
        app.tabs(&[&active]);
        let resolve = |target: &str| {
            let args = json!({ "ref": target, "from": active });
            let result = app.call("resolve_link", args, Some(&active)).unwrap();
            let path = result["resolution"]["path"]
                .as_str()
                .map(|path| relative(&app.root, path));
            (path, result["heading"].clone())
        };
        // The same folder wins; case, heading and display text do not matter;
        // a frontmatter alias names its note.
        assert_eq!(resolve("Travel").0.as_deref(), Some("Archive/Travel.md"));
        assert_eq!(resolve("COOKING").0.as_deref(), Some("Notes/Cooking.md"));
        let (path, heading) = resolve("[[Cooking#Recipes|the recipe section]]");
        assert_eq!(path.as_deref(), Some("Notes/Cooking.md"));
        assert_eq!(heading, "Recipes");
        assert_eq!(resolve("Second Name").0.as_deref(), Some("Aliased.md"));

        let section = app.ok("read_note", json!({ "ref": "Cooking#Recipes" }));
        assert_eq!(
            relative(&app.root, section["path"].as_str().unwrap()),
            "Notes/Cooking.md"
        );
        assert!(!section["content"].as_str().unwrap().is_empty());

        let cooking = app.path("Notes/Cooking.md");
        let backlinks = app.ok("backlinks", json!({ "ref": cooking }));
        let index = Vault::build(&app.root).unwrap();
        assert_eq!(
            backlinks["backlinks"]["total"],
            json!(index.backlinks(&cooking).len())
        );
    }

    #[test]
    fn malformed_and_unknown_calls_are_refused_with_a_reason() {
        let app = App::new("assistant_malformed");
        for args in [
            json!("Index"),
            json!(["Index"]),
            json!({ "ref": "Index", "sneaky": true }),
            json!({ "ref": 42 }),
            json!({}),
            json!(null),
        ] {
            let refusal = app.refused("read_note", args.clone());
            assert!(
                refusal.starts_with("invalid arguments"),
                "{args}: {refusal}"
            );
        }
        // A tool that takes nothing may be called with nothing.
        assert_eq!(app.ok("vault_context", json!(null))["appRunning"], true);
        assert_eq!(
            app.refused("delete_vault", json!({})),
            "no tool is named delete_vault"
        );
        assert_eq!(app.refused("", json!({})), "no tool is named ");
    }

    #[test]
    fn a_vault_deleted_between_calls_is_an_error_not_a_crash() {
        let app = App::new("assistant_deleted");
        app.ok("list_tags", json!({}));
        fs::remove_dir_all(&app.root).unwrap();
        let refusal = app.refused("list_tags", json!({}));
        assert!(refusal.contains("no vault is open"), "{refusal}");
    }
}
