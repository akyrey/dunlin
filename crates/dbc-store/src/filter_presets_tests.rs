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

fn draft(connection: &str, table: &str, name: &str, state: &str) -> FilterPresetDraft {
    FilterPresetDraft {
        connection_id: connection.into(),
        table_key: table.into(),
        name: name.into(),
        state: state.into(),
    }
}

#[test]
fn saves_lists_per_table_and_replaces_by_name() {
    let (_dir, store, connection) = store();

    let first = store
        .save_filter_preset(draft(
            &connection,
            "main.orders",
            " Big ",
            r#"{"filter":"a"}"#,
        ))
        .unwrap();
    store
        .save_filter_preset(draft(&connection, "main.orders", "all", "{}"))
        .unwrap();
    store
        .save_filter_preset(draft(&connection, "main.users", "Big", "{}"))
        .unwrap();
    let replaced = store
        .save_filter_preset(draft(
            &connection,
            "main.orders",
            "Big",
            r#"{"filter":"b"}"#,
        ))
        .unwrap();

    assert_eq!(first.name, "Big");
    assert_eq!(replaced.id, first.id);
    assert_eq!(replaced.state, r#"{"filter":"b"}"#);
    let names: Vec<String> = store
        .list_filter_presets(&connection, "main.orders")
        .unwrap()
        .into_iter()
        .map(|p| p.name)
        .collect();
    assert_eq!(names, vec!["all", "Big"]);
}

#[test]
fn deletes_and_follows_its_connection() {
    let (_dir, store, connection) = store();
    let preset = store
        .save_filter_preset(draft(&connection, "t", "x", "{}"))
        .unwrap();
    store
        .save_filter_preset(draft(&connection, "t", "y", "{}"))
        .unwrap();

    store.delete_filter_preset(&preset.id).unwrap();

    assert!(matches!(
        store.delete_filter_preset(&preset.id),
        Err(StoreError::NotFound(_))
    ));
    assert_eq!(
        store.list_filter_presets(&connection, "t").unwrap().len(),
        1
    );
    store.delete_connection(&connection).unwrap();
    assert!(
        store
            .list_filter_presets(&connection, "t")
            .unwrap()
            .is_empty()
    );
}

#[test]
fn refuses_bad_names_states_and_unknown_connections() {
    let (_dir, store, connection) = store();
    let invalid = |d: FilterPresetDraft| store.save_filter_preset(d).is_err();

    assert!(invalid(draft(&connection, "t", "  ", "{}")));
    assert!(invalid(draft(&connection, "t", &"x".repeat(201), "{}")));
    assert!(invalid(draft(&connection, "", "x", "{}")));
    assert!(invalid(draft(&connection, "t", "x", "[1]")));
    assert!(invalid(draft(&connection, "t", "x", "not json")));
    let huge = format!(r#"{{"filter":"{}"}}"#, "a".repeat(MAX_PRESET_STATE_BYTES));
    assert!(invalid(draft(&connection, "t", "x", &huge)));
    assert!(invalid(draft("missing", "t", "x", "{}")));
}
