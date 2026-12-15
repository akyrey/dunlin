//! Local application state in one SQLite file. Secrets never go here (see SECURITY.md).

mod connection_order;
mod connections;
mod filter_presets;
mod history;
mod history_export;
mod known_hosts;
mod migrations;
mod profile;
mod saved_queries;
mod saved_query_versions;
mod secrets;
mod settings;
mod snippets;

use std::path::Path;

pub use connections::MAX_QUERY_TIMEOUT_SECS;
pub use filter_presets::{FilterPreset, FilterPresetDraft};
pub use history::{
    DEFAULT_HISTORY_CAP, HistoryEntry, HistoryFilter, HistoryOutcome, HistoryQuery,
    MAX_HISTORY_PAGE, NewHistoryEntry,
};
pub use history_export::{format_timestamp, history_sql};
pub use known_hosts::KnownHost;
pub use profile::{
    ConnectionDraft, ConnectionProfile, SshAuthMethod, SshHostSettings, SshSettings, TlsSettings,
};
pub use saved_queries::{SavedQuery, SavedQueryDraft};
pub use saved_query_versions::{MAX_SAVED_QUERY_VERSIONS, SavedQueryVersion};
pub use secrets::{
    KEYCHAIN_SERVICE, KeychainSecretStore, MemorySecretStore, SecretKind, SecretStore,
};
pub use settings::{EditorKeymap, PreviewPolicy, Settings, Theme};
pub use snippets::{Snippet, SnippetDraft};

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("store database error: {0}")]
    Database(#[from] rusqlite::Error),
    #[error("stored options are not valid JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("no connection with id {0}")]
    NotFound(String),
    #[error("{0}")]
    Invalid(String),
    /// Never contains secret material.
    #[error("{0}")]
    Keychain(String),
    #[error(
        "the store was written by a newer version (schema {found}, this version supports {supported})"
    )]
    TooNew { found: u32, supported: u32 },
}

/// The application's store. Synchronous: callers run it on a blocking thread.
pub struct Store {
    connection: rusqlite::Connection,
}

impl Store {
    /// Opens the store at `path`, creating it if needed, and applies pending migrations.
    pub fn open(path: &Path) -> Result<Self, StoreError> {
        let connection = rusqlite::Connection::open(path)?;
        Self::init(connection)
    }

    fn init(connection: rusqlite::Connection) -> Result<Self, StoreError> {
        connection.execute_batch("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;")?;
        migrations::migrate(&connection)?;
        Ok(Self { connection })
    }

    /// Schema version after migrations.
    pub fn schema_version(&self) -> Result<u32, StoreError> {
        migrations::current_version(&self.connection)
    }
}

#[cfg(test)]
mod tests;
