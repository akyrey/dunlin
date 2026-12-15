//! Filter presets per table (task 11.9).

use dbc_store::{FilterPreset, StoreError};

use crate::error::AppError;
use crate::ipc::{FilterPresetIdArgs, FilterPresetListArgs, FilterPresetSaveArgs};
use crate::state::AppState;

fn not_found(error: StoreError) -> AppError {
    match error {
        StoreError::NotFound(_) => AppError::not_found("The filter preset"),
        other => AppError::from(other),
    }
}

pub async fn filter_preset_list(
    state: &AppState,
    args: FilterPresetListArgs,
) -> Result<Vec<FilterPreset>, AppError> {
    state
        .with_store(move |store| {
            store
                .list_filter_presets(&args.connection_id, &args.table_key)
                .map_err(AppError::from)
        })
        .await
}

pub async fn filter_preset_save(
    state: &AppState,
    args: FilterPresetSaveArgs,
) -> Result<FilterPreset, AppError> {
    let draft = args.preset;
    state
        .with_store(move |store| {
            // A preset belongs to a saved connection.
            store.get_connection(&draft.connection_id)?;
            store.save_filter_preset(draft).map_err(not_found)
        })
        .await
}

pub async fn filter_preset_delete(
    state: &AppState,
    args: FilterPresetIdArgs,
) -> Result<(), AppError> {
    state
        .with_store(move |store| store.delete_filter_preset(&args.id).map_err(not_found))
        .await
}
