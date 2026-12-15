//! Snippet commands (task 11.15).
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)] // test code

mod common;

use dbc_store::SnippetDraft;
use dunlin_lib::commands;
use dunlin_lib::ipc::{SnippetIdArgs, SnippetSaveArgs};

use common::Fixture;

fn save(connection_id: Option<String>, prefix: &str) -> SnippetSaveArgs {
    SnippetSaveArgs {
        snippet: SnippetDraft {
            id: None,
            connection_id,
            name: format!("{prefix} snippet"),
            prefix: prefix.into(),
            body: "SELECT ${1:column} FROM ${2:table};".into(),
        },
    }
}

#[tokio::test]
async fn snippets_save_list_and_delete() {
    let fixture = Fixture::new();
    let profile = fixture.saved(&fixture.database(), false).await;

    let global = commands::snippet_save(&fixture.state, save(None, "sel"))
        .await
        .unwrap();
    commands::snippet_save(&fixture.state, save(Some(profile.id.clone()), "cnt"))
        .await
        .unwrap();
    let listed = commands::snippet_list(&fixture.state).await.unwrap();
    commands::snippet_delete(
        &fixture.state,
        SnippetIdArgs {
            id: global.id.clone(),
        },
    )
    .await
    .unwrap();
    let again = commands::snippet_delete(&fixture.state, SnippetIdArgs { id: global.id })
        .await
        .unwrap_err();

    assert_eq!(listed.len(), 2);
    assert_eq!(again.code, "not_found");
}

#[tokio::test]
async fn a_snippet_for_an_unknown_connection_is_refused() {
    let fixture = Fixture::new();

    let error = commands::snippet_save(&fixture.state, save(Some("nope".into()), "sel"))
        .await
        .unwrap_err();

    assert_eq!(error.code, "not_found");
}
