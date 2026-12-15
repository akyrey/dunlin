//! Filter preset commands (task 11.9).
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)] // test code

mod common;

use dbc_store::FilterPresetDraft;
use dunlin_lib::commands;
use dunlin_lib::ipc::{FilterPresetIdArgs, FilterPresetListArgs, FilterPresetSaveArgs};

use common::Fixture;

fn save(connection_id: &str, name: &str) -> FilterPresetSaveArgs {
    FilterPresetSaveArgs {
        preset: FilterPresetDraft {
            connection_id: connection_id.into(),
            table_key: "main.orders".into(),
            name: name.into(),
            state: r#"{"filter":"total > 1"}"#.into(),
        },
    }
}

fn list(connection_id: &str) -> FilterPresetListArgs {
    FilterPresetListArgs {
        connection_id: connection_id.into(),
        table_key: "main.orders".into(),
    }
}

#[tokio::test]
async fn presets_save_list_and_delete_for_a_saved_connection() {
    let fixture = Fixture::new();
    let profile = fixture.saved(&fixture.database(), false).await;

    let saved = commands::filter_preset_save(&fixture.state, save(&profile.id, "big"))
        .await
        .unwrap();
    let listed = commands::filter_preset_list(&fixture.state, list(&profile.id))
        .await
        .unwrap();
    commands::filter_preset_delete(
        &fixture.state,
        FilterPresetIdArgs {
            id: saved.id.clone(),
        },
    )
    .await
    .unwrap();
    let missing =
        commands::filter_preset_delete(&fixture.state, FilterPresetIdArgs { id: saved.id })
            .await
            .unwrap_err();

    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].state, r#"{"filter":"total > 1"}"#);
    assert_eq!(missing.code, "not_found");
}

#[tokio::test]
async fn a_preset_needs_a_saved_connection() {
    let fixture = Fixture::new();

    let error = commands::filter_preset_save(&fixture.state, save("nope", "big"))
        .await
        .unwrap_err();

    assert_eq!(error.code, "not_found");
}
