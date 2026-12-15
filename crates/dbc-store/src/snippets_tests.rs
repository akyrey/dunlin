#![allow(clippy::unwrap_used)]

use std::collections::BTreeMap;

use dbc_core::driver::DriverKind;

use super::*;
use crate::{ConnectionDraft, TlsSettings};

fn store() -> (tempfile::TempDir, Store, String) {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(&dir.path().join("store.db")).unwrap();
    let profile = store
        .save_connection(ConnectionDraft {
            id: None,
            name: "local".into(),
            driver: DriverKind::Sqlite,
            color: None,
            read_only: false,
            host: None,
            port: None,
            database: None,
            user: None,
            file_path: Some("/tmp/x.db".into()),
            options: BTreeMap::new(),
            tls: TlsSettings::default(),
            ssh: None,
            always_preview: false,
            folder: None,
            query_timeout_secs: None,
        })
        .unwrap();
    (dir, store, profile.id)
}

fn draft(prefix: &str, connection: Option<&str>) -> SnippetDraft {
    SnippetDraft {
        id: None,
        connection_id: connection.map(str::to_owned),
        name: format!(" {prefix} snippet "),
        prefix: format!(" {prefix} "),
        body: "SELECT * FROM ${1:table} WHERE ${2:condition};".into(),
    }
}

#[test]
fn saves_lists_updates_and_deletes() {
    let (_dir, store, connection) = store();

    let global = store.save_snippet(draft("sel", None)).unwrap();
    let local = store.save_snippet(draft("ins", Some(&connection))).unwrap();
    let updated = store
        .save_snippet(SnippetDraft {
            id: Some(local.id.clone()),
            body: "INSERT INTO ${1:t} VALUES (${2});".into(),
            ..draft("ins", Some(&connection))
        })
        .unwrap();

    assert_eq!(global.prefix, "sel");
    assert_eq!(global.name, "sel snippet");
    assert_eq!(updated.id, local.id);
    assert_eq!(updated.body, "INSERT INTO ${1:t} VALUES (${2});");
    let prefixes: Vec<String> = store
        .list_snippets()
        .unwrap()
        .into_iter()
        .map(|s| s.prefix)
        .collect();
    assert_eq!(prefixes, vec!["ins", "sel"]);
    store.delete_snippet(&global.id).unwrap();
    assert!(matches!(
        store.delete_snippet(&global.id),
        Err(StoreError::NotFound(_))
    ));
}

#[test]
fn refuses_bad_drafts_and_follows_its_connection() {
    let (_dir, store, connection) = store();
    store
        .save_snippet(draft("kept", Some(&connection)))
        .unwrap();
    let refused = |d: SnippetDraft| matches!(store.save_snippet(d), Err(StoreError::Invalid(_)));

    assert!(refused(SnippetDraft {
        name: " ".into(),
        ..draft("a", None)
    }));
    assert!(refused(SnippetDraft {
        prefix: "two words".into(),
        ..draft("a", None)
    }));
    assert!(refused(draft(&"p".repeat(51), None)));
    assert!(refused(SnippetDraft {
        body: "  ".into(),
        ..draft("a", None)
    }));
    assert!(refused(SnippetDraft {
        body: "x".repeat(MAX_SNIPPET_BODY_BYTES + 1),
        ..draft("a", None)
    }));
    assert!(matches!(
        store.save_snippet(SnippetDraft {
            id: Some("nope".into()),
            ..draft("a", None)
        }),
        Err(StoreError::NotFound(_))
    ));
    store.delete_connection(&connection).unwrap();
    assert!(store.list_snippets().unwrap().is_empty());
}
