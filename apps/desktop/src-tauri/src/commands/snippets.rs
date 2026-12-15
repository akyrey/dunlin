//! Snippets (task 11.15).

use dbc_store::{Snippet, StoreError};

use crate::error::AppError;
use crate::ipc::{SnippetIdArgs, SnippetSaveArgs};
use crate::state::AppState;

fn not_found(error: StoreError) -> AppError {
    match error {
        StoreError::NotFound(_) => AppError::not_found("The snippet"),
        other => AppError::from(other),
    }
}

pub async fn snippet_list(state: &AppState) -> Result<Vec<Snippet>, AppError> {
    state
        .with_store(|store| store.list_snippets().map_err(AppError::from))
        .await
}

pub async fn snippet_save(state: &AppState, args: SnippetSaveArgs) -> Result<Snippet, AppError> {
    let draft = args.snippet;
    state
        .with_store(move |store| {
            if let Some(connection) = &draft.connection_id {
                // A per-connection snippet needs a connection that exists.
                store.get_connection(connection)?;
            }
            store.save_snippet(draft).map_err(not_found)
        })
        .await
}

pub async fn snippet_delete(state: &AppState, args: SnippetIdArgs) -> Result<(), AppError> {
    state
        .with_store(move |store| store.delete_snippet(&args.id).map_err(not_found))
        .await
}
