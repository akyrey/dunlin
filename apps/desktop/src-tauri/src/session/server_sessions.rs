//! The server's sessions, seen through this session's metadata connection (task 11.20).

use std::collections::HashSet;

use dbc_core::DbError;
use dbc_core::server_sessions::{EndSession, ServerSession};

use super::Session;

impl Session {
    /// Every session on the server, with this app session's own connections marked.
    pub async fn server_sessions(&self) -> Result<Vec<ServerSession>, DbError> {
        let connection = self.metadata().await?;
        let result = connection.server_sessions().await;
        let listed = self.check_metadata(&connection, result).await?;
        let own = self.own_server_session_ids().await;
        Ok(listed
            .into_iter()
            .map(|session| ServerSession {
                own: own.contains(&session.id),
                ..session
            })
            .collect())
    }

    /// The ids of the metadata connection and of every tab's connection.
    pub async fn own_server_session_ids(&self) -> HashSet<String> {
        let metadata = self.metadata.lock().await.clone();
        let tabs: Vec<_> = self.tabs.lock().await.values().cloned().collect();
        metadata
            .into_iter()
            .chain(tabs)
            .filter_map(|connection| connection.server_session_id())
            .collect()
    }

    /// Ends another session through the metadata connection. The caller refuses read-only
    /// connections and the app's own sessions.
    pub async fn end_server_session(&self, id: &str, how: EndSession) -> Result<(), DbError> {
        let connection = self.metadata().await?;
        let result = connection.end_session(id, how).await;
        self.check_metadata(&connection, result).await
    }
}
