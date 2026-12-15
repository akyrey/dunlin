//! Saved query versions (task 11.16): the texts a saved query had before each save that
//! changed it, newest first, at most `MAX_SAVED_QUERY_VERSIONS` per query.

use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::{SavedQuery, Store, StoreError};

pub const MAX_SAVED_QUERY_VERSIONS: usize = 50;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct SavedQueryVersion {
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub id: i64,
    pub query_id: String,
    pub sql: String,
    /// When this text was saved: the query's `updated_at` at the time.
    pub saved_at: i64,
}

impl Store {
    /// Keeps `previous`'s text as a version and drops the oldest past the cap. The caller
    /// holds the transaction.
    pub(crate) fn record_version(&self, previous: &SavedQuery) -> Result<(), StoreError> {
        self.connection.execute(
            "INSERT INTO saved_query_versions (query_id, sql, saved_at) VALUES (?1, ?2, ?3)",
            params![previous.id, previous.sql, previous.updated_at],
        )?;
        // The cap is a small constant; the conversion cannot fail in practice.
        let keep = i64::try_from(MAX_SAVED_QUERY_VERSIONS).unwrap_or(i64::MAX);
        self.connection.execute(
            "DELETE FROM saved_query_versions WHERE query_id = ?1 AND id NOT IN (
               SELECT id FROM saved_query_versions WHERE query_id = ?1 ORDER BY id DESC LIMIT ?2
             )",
            params![previous.id, keep],
        )?;
        Ok(())
    }

    /// The query's earlier texts, newest first.
    pub fn list_saved_query_versions(
        &self,
        query_id: &str,
    ) -> Result<Vec<SavedQueryVersion>, StoreError> {
        let mut statement = self.connection.prepare(
            "SELECT id, query_id, sql, saved_at FROM saved_query_versions
             WHERE query_id = ?1 ORDER BY id DESC",
        )?;
        let rows = statement.query_map([query_id], |row| {
            Ok(SavedQueryVersion {
                id: row.get(0)?,
                query_id: row.get(1)?,
                sql: row.get(2)?,
                saved_at: row.get(3)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use crate::{SavedQueryDraft, Store};

    use super::MAX_SAVED_QUERY_VERSIONS;

    fn store() -> (tempfile::TempDir, Store) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("store.db")).unwrap();
        (dir, store)
    }

    fn save(store: &Store, id: Option<String>, name: &str, sql: &str) -> String {
        store
            .save_query(SavedQueryDraft {
                id,
                connection_id: None,
                name: name.into(),
                sql: sql.into(),
            })
            .unwrap()
            .id
    }

    #[test]
    fn keeps_the_old_text_when_the_sql_changes_newest_first() {
        let (_dir, store) = store();
        let id = save(&store, None, "q", "SELECT 1");

        save(&store, Some(id.clone()), "renamed", "SELECT 1");
        save(&store, Some(id.clone()), "renamed", "SELECT 2");
        save(&store, Some(id.clone()), "renamed", "SELECT 3");

        let texts: Vec<String> = store
            .list_saved_query_versions(&id)
            .unwrap()
            .into_iter()
            .map(|v| v.sql)
            .collect();
        assert_eq!(texts, vec!["SELECT 2", "SELECT 1"]);
    }

    #[test]
    fn keeps_at_most_the_cap_and_goes_with_the_query() {
        let (_dir, store) = store();
        let id = save(&store, None, "q", "SELECT 0");
        let other = save(&store, None, "other", "SELECT 'a'");
        save(&store, Some(other.clone()), "other", "SELECT 'b'");

        for n in 1..=MAX_SAVED_QUERY_VERSIONS + 5 {
            save(&store, Some(id.clone()), "q", &format!("SELECT {n}"));
        }

        let versions = store.list_saved_query_versions(&id).unwrap();
        assert_eq!(versions.len(), MAX_SAVED_QUERY_VERSIONS);
        assert_eq!(
            versions[0].sql,
            format!("SELECT {}", MAX_SAVED_QUERY_VERSIONS + 4)
        );
        assert_eq!(versions[MAX_SAVED_QUERY_VERSIONS - 1].sql, "SELECT 5");
        assert_eq!(store.list_saved_query_versions(&other).unwrap().len(), 1);

        store.delete_saved_query(&id).unwrap();
        assert!(store.list_saved_query_versions(&id).unwrap().is_empty());
        assert_eq!(store.list_saved_query_versions(&other).unwrap().len(), 1);
    }
}
