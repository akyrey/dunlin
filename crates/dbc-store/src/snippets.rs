//! Snippets (task 11.15): a name, a completion prefix and a CodeMirror snippet body, for one
//! connection or for all of them.

use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::connections::now_millis;
use crate::{Store, StoreError};

const MAX_NAME_LENGTH: usize = 200;
const MAX_PREFIX_LENGTH: usize = 50;
pub const MAX_SNIPPET_BODY_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct Snippet {
    pub id: String,
    /// `None`: offered for every connection.
    pub connection_id: Option<String>,
    pub name: String,
    /// What the user types for completion to offer it.
    pub prefix: String,
    /// CodeMirror snippet syntax: `${1:placeholder}`, `${}`.
    pub body: String,
    pub updated_at: i64,
}

/// A snippet to create (`id` absent) or update.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct SnippetDraft {
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub connection_id: Option<String>,
    pub name: String,
    pub prefix: String,
    pub body: String,
}

const COLUMNS: &str = "id, connection_id, name, prefix, body, updated_at";

fn snippet_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Snippet> {
    Ok(Snippet {
        id: row.get(0)?,
        connection_id: row.get(1)?,
        name: row.get(2)?,
        prefix: row.get(3)?,
        body: row.get(4)?,
        updated_at: row.get(5)?,
    })
}

/// The trimmed name and prefix, or why the draft is refused.
fn validate(draft: &SnippetDraft) -> Result<(String, String), StoreError> {
    let invalid = |what: String| Err(StoreError::Invalid(what));
    let name = draft.name.trim().to_owned();
    let prefix = draft.prefix.trim().to_owned();
    if name.is_empty() {
        return invalid("The snippet needs a name".into());
    }
    if name.chars().count() > MAX_NAME_LENGTH {
        return invalid(format!(
            "The name is longer than {MAX_NAME_LENGTH} characters"
        ));
    }
    if prefix.is_empty() || prefix.chars().any(char::is_whitespace) {
        return invalid("The prefix must be one word".into());
    }
    if prefix.chars().count() > MAX_PREFIX_LENGTH {
        return invalid(format!(
            "The prefix is longer than {MAX_PREFIX_LENGTH} characters"
        ));
    }
    if draft.body.trim().is_empty() {
        return invalid("The snippet needs a body".into());
    }
    if draft.body.len() > MAX_SNIPPET_BODY_BYTES {
        return invalid("The snippet is too large".into());
    }
    Ok((name, prefix))
}

impl Store {
    pub fn list_snippets(&self) -> Result<Vec<Snippet>, StoreError> {
        let mut statement = self.connection.prepare(&format!(
            "SELECT {COLUMNS} FROM snippets ORDER BY prefix, name COLLATE NOCASE, id"
        ))?;
        let rows = statement.query_map([], snippet_from_row)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn save_snippet(&self, draft: SnippetDraft) -> Result<Snippet, StoreError> {
        let (name, prefix) = validate(&draft)?;
        let now = now_millis();
        let id = match &draft.id {
            Some(id) => {
                let changed = self.connection.execute(
                    "UPDATE snippets SET connection_id = ?2, name = ?3, prefix = ?4, body = ?5,
                     updated_at = ?6 WHERE id = ?1",
                    params![id, draft.connection_id, name, prefix, draft.body, now],
                )?;
                if changed == 0 {
                    return Err(StoreError::NotFound(id.clone()));
                }
                id.clone()
            }
            None => {
                let id = uuid::Uuid::new_v4().to_string();
                self.connection.execute(
                    "INSERT INTO snippets (id, connection_id, name, prefix, body, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![id, draft.connection_id, name, prefix, draft.body, now],
                )?;
                id
            }
        };
        self.connection
            .query_row(
                &format!("SELECT {COLUMNS} FROM snippets WHERE id = ?1"),
                [&id],
                snippet_from_row,
            )
            .optional()?
            .ok_or(StoreError::NotFound(id))
    }

    pub fn delete_snippet(&self, id: &str) -> Result<(), StoreError> {
        let deleted = self
            .connection
            .execute("DELETE FROM snippets WHERE id = ?1", [id])?;
        if deleted == 0 {
            return Err(StoreError::NotFound(id.to_owned()));
        }
        Ok(())
    }
}

#[cfg(test)]
#[path = "snippets_tests.rs"]
mod tests;
