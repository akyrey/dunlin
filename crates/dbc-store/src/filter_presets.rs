//! Filter presets (task 11.9): a table's filter, conditions and sort saved under a name.
//!
//! The store keeps the preset's `state` as the app's JSON document: it checks that it is a
//! JSON object of bounded size, and the app reads it back defensively.

use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::connections::now_millis;
use crate::{Store, StoreError};

const MAX_NAME_LENGTH: usize = 200;
/// Far above any real filter, low enough that a bad caller cannot bloat the store.
pub const MAX_PRESET_STATE_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct FilterPreset {
    pub id: String,
    pub connection_id: String,
    /// The app's key for the table (namespace and name).
    pub table_key: String,
    pub name: String,
    /// JSON object written by the app.
    pub state: String,
    pub updated_at: i64,
}

/// A preset to save. A preset with the same name on the same table is replaced.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct FilterPresetDraft {
    pub connection_id: String,
    pub table_key: String,
    pub name: String,
    pub state: String,
}

const COLUMNS: &str = "id, connection_id, table_key, name, state, updated_at";

fn preset_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<FilterPreset> {
    Ok(FilterPreset {
        id: row.get(0)?,
        connection_id: row.get(1)?,
        table_key: row.get(2)?,
        name: row.get(3)?,
        state: row.get(4)?,
        updated_at: row.get(5)?,
    })
}

fn validate(draft: &FilterPresetDraft) -> Result<String, StoreError> {
    let name = draft.name.trim().to_owned();
    if name.is_empty() {
        return Err(StoreError::Invalid("The preset needs a name".into()));
    }
    if name.chars().count() > MAX_NAME_LENGTH {
        return Err(StoreError::Invalid(format!(
            "The name is longer than {MAX_NAME_LENGTH} characters"
        )));
    }
    if draft.table_key.is_empty() {
        return Err(StoreError::Invalid("The preset needs a table".into()));
    }
    if draft.state.len() > MAX_PRESET_STATE_BYTES {
        return Err(StoreError::Invalid("The preset is too large".into()));
    }
    let parsed: serde_json::Value = serde_json::from_str(&draft.state)?;
    if !parsed.is_object() {
        return Err(StoreError::Invalid(
            "The preset is not a JSON object".into(),
        ));
    }
    Ok(name)
}

impl Store {
    /// The table's presets, by name.
    pub fn list_filter_presets(
        &self,
        connection_id: &str,
        table_key: &str,
    ) -> Result<Vec<FilterPreset>, StoreError> {
        let mut statement = self.connection.prepare(&format!(
            "SELECT {COLUMNS} FROM filter_presets WHERE connection_id = ?1 AND table_key = ?2
             ORDER BY name COLLATE NOCASE, id"
        ))?;
        let rows = statement.query_map([connection_id, table_key], preset_from_row)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn save_filter_preset(&self, draft: FilterPresetDraft) -> Result<FilterPreset, StoreError> {
        let name = validate(&draft)?;
        self.connection.execute(
            "INSERT INTO filter_presets (id, connection_id, table_key, name, state, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT (connection_id, table_key, name)
             DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at",
            params![
                uuid::Uuid::new_v4().to_string(),
                draft.connection_id,
                draft.table_key,
                name,
                draft.state,
                now_millis()
            ],
        )?;
        self.connection
            .query_row(
                &format!(
                    "SELECT {COLUMNS} FROM filter_presets
                     WHERE connection_id = ?1 AND table_key = ?2 AND name = ?3"
                ),
                params![draft.connection_id, draft.table_key, name],
                preset_from_row,
            )
            .optional()?
            .ok_or(StoreError::NotFound(name))
    }

    pub fn delete_filter_preset(&self, id: &str) -> Result<(), StoreError> {
        let deleted = self
            .connection
            .execute("DELETE FROM filter_presets WHERE id = ?1", [id])?;
        if deleted == 0 {
            return Err(StoreError::NotFound(id.to_owned()));
        }
        Ok(())
    }
}

#[cfg(test)]
#[path = "filter_presets_tests.rs"]
mod tests;
