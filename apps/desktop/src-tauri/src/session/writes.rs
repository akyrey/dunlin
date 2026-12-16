//! Unlocking and locking writes on a read-only connection (task 11.22). Both reconnect: the
//! session is replaced, under the same id, by one whose connections carry the other guard. The
//! unlock lives only in memory, so closing the session or restarting is read-only again.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use tokio::sync::Mutex;

use crate::error::AppError;

use super::schema::SchemaCache;
use super::{Session, SessionManager, poisoned};

impl SessionManager {
    /// Reopens the session with `read_only` as its guard and returns the new one. Refused while
    /// a statement runs or a manual transaction is open, since reconnecting would end them.
    /// If the new connection fails, the old session stays as it was.
    pub async fn reopen(
        &self,
        session_id: &str,
        read_only: bool,
    ) -> Result<Arc<Session>, AppError> {
        let old = self.get(session_id).await?;
        if old.read_only == read_only {
            return Ok(old);
        }
        old.check_idle()?;
        let config = dbc_core::driver::ConnectionConfig {
            read_only,
            ..old.config.clone()
        };
        let metadata = old
            .driver
            .connect(&config)
            .await
            .map_err(crate::connect::connect_error)?;
        let tunnel = old
            .tunnel
            .lock()
            .map_err(|_| AppError::from(poisoned()))?
            .take();
        // No transaction is open (checked above); each tab keeps its manual or auto-commit mode.
        let transactions = old
            .transactions
            .lock()
            .map_err(|_| AppError::from(poisoned()))?
            .clone();
        let tab_namespaces = old
            .tab_namespaces
            .lock()
            .map_err(|_| AppError::from(poisoned()))?
            .clone();
        let session = Arc::new(Session {
            id: old.id.clone(),
            connection_id: old.connection_id.clone(),
            kind: old.kind,
            capabilities: old.capabilities,
            read_only,
            dialect: Arc::clone(&old.dialect),
            driver: Arc::clone(&old.driver),
            config,
            metadata: Mutex::new(Some(metadata)),
            schema: SchemaCache::default(),
            tabs: Mutex::new(HashMap::new()),
            running: std::sync::Mutex::new(HashSet::new()),
            tunnel: std::sync::Mutex::new(tunnel),
            transactions: std::sync::Mutex::new(transactions),
            tab_namespaces: std::sync::Mutex::new(tab_namespaces),
            query_timeout: old.query_timeout,
        });
        self.sessions
            .write()
            .await
            .insert(session.id.clone(), Arc::clone(&session));
        if let Err(error) = old.close_connections().await {
            tracing::warn!(code = ?error.code, "closing the connections replaced by a reopen failed");
        }
        Ok(session)
    }
}

impl Session {
    /// Nothing that a reconnect would cut short: no statement running, no open transaction.
    fn check_idle(&self) -> Result<(), AppError> {
        let running = self
            .running
            .lock()
            .map_err(|_| AppError::from(poisoned()))?;
        if !running.is_empty() {
            return Err(AppError::invalid(
                "Wait for the running statements to finish, or cancel them, first",
            ));
        }
        let transactions = self
            .transactions
            .lock()
            .map_err(|_| AppError::from(poisoned()))?;
        if transactions.values().any(|state| state.open) {
            return Err(AppError::invalid(
                "Commit or roll back the open transaction first",
            ));
        }
        Ok(())
    }
}
