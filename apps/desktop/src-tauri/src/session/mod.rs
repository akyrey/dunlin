//! Open sessions. `SessionManager` is the only shared mutable state in the backend.

mod health;
mod kv;
mod schema;
mod server_sessions;
mod timeout;
mod transaction;
mod writes;

pub use health::{Health, PING_INTERVAL};
pub use transaction::TransactionState;

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

use dbc_core::dialect::Dialect;
use dbc_core::driver::{Capabilities, Connection, ConnectionConfig, Driver, DriverKind};
use dbc_core::result::{ExecuteOptions, StatementOutcome};
use dbc_core::schema::{
    CompletionSchema, Namespace, NamespaceRef, ObjectSummary, TableInfo, TableRef,
};
use dbc_core::schema_edit::{SchemaEdit, SchemaPlan};
use dbc_core::{DbError, DbErrorCode};
use dbc_tunnel::Tunnel;
use tokio::sync::{Mutex, RwLock};

use crate::error::AppError;
use schema::SchemaCache;

/// An opened connection profile: a metadata connection plus one connection per editor tab.
pub struct Session {
    pub id: String,
    pub connection_id: String,
    pub kind: DriverKind,
    pub capabilities: Capabilities,
    pub read_only: bool,
    pub dialect: Arc<dyn Dialect>,
    driver: Arc<dyn Driver>,
    config: ConnectionConfig,
    /// Serves the schema browser; reopened on next use after it is lost.
    metadata: Mutex<Option<Arc<dyn Connection>>>,
    schema: SchemaCache,
    tabs: Mutex<HashMap<String, Arc<dyn Connection>>>,
    /// Tabs with a statement in flight; only these can be cancelled.
    running: std::sync::Mutex<HashSet<String>>,
    /// The SSH tunnel every connection of this session dials through, if any.
    tunnel: std::sync::Mutex<Option<Tunnel>>,
    /// Manual transaction mode per tab.
    transactions: transaction::Transactions,
    /// The database each tab chose (D-046), applied again when its connection is reopened.
    tab_namespaces: std::sync::Mutex<HashMap<String, NamespaceRef>>,
    /// The connection's query timeout (task 11.19); `None` lets statements run until they end.
    query_timeout: Option<Duration>,
}

/// Removes a tab from the running set when the statement finishes, however it finishes.
struct Running<'a> {
    session: &'a Session,
    tab_id: String,
}

impl Drop for Running<'_> {
    fn drop(&mut self) {
        if let Ok(mut running) = self.session.running.lock() {
            running.remove(&self.tab_id);
        }
    }
}

impl Session {
    /// Runs one statement on the tab's connection. A connection found to be lost is dropped,
    /// so the next run reconnects; the statement itself is never re-run (ARCHITECTURE.md).
    pub async fn execute(
        &self,
        tab_id: &str,
        sql: &str,
        options: &ExecuteOptions,
    ) -> Result<StatementOutcome, DbError> {
        self.on_tab_timed(tab_id, |connection| async move {
            connection.execute(sql, options).await
        })
        .await
    }

    /// Runs `work` on the tab's own connection (an editor tab or a table data view), marked as
    /// running so it can be cancelled. A lost connection is dropped so the next call reconnects.
    pub async fn on_tab<T, F, Fut>(&self, tab_id: &str, work: F) -> Result<T, DbError>
    where
        F: FnOnce(Arc<dyn Connection>) -> Fut,
        Fut: Future<Output = Result<T, DbError>>,
    {
        let connection = self.tab_connection(tab_id).await?;
        let outcome = {
            let _running = self.mark_running(tab_id)?;
            work(Arc::clone(&connection)).await
        };
        if let Err(error) = &outcome
            && (error.code == DbErrorCode::ConnectionLost || connection.is_broken())
        {
            self.forget_tab(tab_id, &connection).await;
        }
        outcome
    }

    fn mark_running(&self, tab_id: &str) -> Result<Running<'_>, DbError> {
        let mut running = self.running.lock().map_err(|_| poisoned())?;
        if !running.insert(tab_id.to_owned()) {
            return Err(DbError::new(
                DbErrorCode::Internal,
                "A statement is already running in this tab",
            ));
        }
        Ok(Running {
            session: self,
            tab_id: tab_id.to_owned(),
        })
    }

    /// Cancels the tab's running statement. Without one, this does nothing.
    pub async fn cancel(&self, tab_id: &str) -> Result<(), DbError> {
        let is_running = self
            .running
            .lock()
            .map_err(|_| poisoned())?
            .contains(tab_id);
        if !is_running {
            return Ok(());
        }
        let connection = self.tabs.lock().await.get(tab_id).cloned();
        match connection {
            Some(connection) => connection.cancel_handle().cancel().await,
            None => Ok(()),
        }
    }

    /// Drops a lost connection, unless the tab already has a newer one.
    async fn forget_tab(&self, tab_id: &str, lost: &Arc<dyn Connection>) {
        self.transaction_lost(tab_id);
        let mut tabs = self.tabs.lock().await;
        if tabs
            .get(tab_id)
            .is_some_and(|current| Arc::ptr_eq(current, lost))
        {
            tabs.remove(tab_id);
        }
        drop(tabs);
        // Closing a lost connection only releases local resources; its error carries nothing.
        let _ = lost.close().await;
    }

    /// The tab's own connection, opened on first use (DECISIONS D-007), in the database the
    /// tab chose. A choice that no longer applies (the database was dropped) is forgotten.
    pub async fn tab_connection(&self, tab_id: &str) -> Result<Arc<dyn Connection>, DbError> {
        let mut tabs = self.tabs.lock().await;
        if let Some(connection) = tabs.get(tab_id) {
            return Ok(Arc::clone(connection));
        }
        let connection = self.driver.connect(&self.config).await?;
        if let Some(namespace) = self.chosen_namespace(tab_id)?
            && let Err(error) = connection.use_namespace(&namespace).await
        {
            self.tab_namespaces
                .lock()
                .map_err(|_| poisoned())?
                .remove(tab_id);
            // The connection was never handed out; closing it only releases local resources.
            let _ = connection.close().await;
            return Err(DbError {
                message: format!(
                    "The tab's database {} could not be selected again: {}",
                    namespace.schema.unwrap_or_default(),
                    error.message
                ),
                ..error
            });
        }
        tabs.insert(tab_id.to_owned(), Arc::clone(&connection));
        Ok(connection)
    }

    fn chosen_namespace(&self, tab_id: &str) -> Result<Option<NamespaceRef>, DbError> {
        let chosen = self.tab_namespaces.lock().map_err(|_| poisoned())?;
        Ok(chosen.get(tab_id).cloned())
    }

    /// Makes `namespace` the tab's database (D-046), on its connection now and on any it
    /// reconnects with. Waits for no statement: a running tab refuses like a second run.
    pub async fn use_namespace(
        &self,
        tab_id: &str,
        namespace: NamespaceRef,
    ) -> Result<(), DbError> {
        if !self.capabilities.multiple_databases {
            return Err(DbError::unsupported("use_namespace"));
        }
        let chosen = namespace.clone();
        self.on_tab(tab_id, |connection| async move {
            connection.use_namespace(&chosen).await
        })
        .await?;
        self.tab_namespaces
            .lock()
            .map_err(|_| poisoned())?
            .insert(tab_id.to_owned(), namespace);
        Ok(())
    }

    /// The tab's database as its connection reports it, which a `USE` statement may have
    /// changed; that becomes the tab's choice. Without a connection, the choice or the
    /// profile's database.
    pub async fn tab_namespace(&self, tab_id: &str) -> Result<Option<NamespaceRef>, DbError> {
        let connection = self.tabs.lock().await.get(tab_id).cloned();
        let Some(connection) = connection else {
            let configured = self.config.database.clone().map(|schema| NamespaceRef {
                catalog: None,
                schema: Some(schema),
            });
            return Ok(self.chosen_namespace(tab_id)?.or(configured));
        };
        let current = connection.default_namespace().await?;
        let mut chosen = self.tab_namespaces.lock().map_err(|_| poisoned())?;
        match &current {
            Some(namespace) => chosen.insert(tab_id.to_owned(), namespace.clone()),
            None => chosen.remove(tab_id),
        };
        Ok(current)
    }

    pub async fn close_tab(&self, tab_id: &str) -> Result<(), DbError> {
        // Closing the connection rolls back an open transaction; the mode goes with the tab.
        if let Ok(mut all) = self.transactions.lock() {
            all.remove(tab_id);
        }
        if let Ok(mut chosen) = self.tab_namespaces.lock() {
            chosen.remove(tab_id);
        }
        let removed = self.tabs.lock().await.remove(tab_id);
        match removed {
            Some(connection) => connection.close().await,
            None => Ok(()),
        }
    }

    pub async fn open_tab_count(&self) -> usize {
        self.tabs.lock().await.len()
    }

    /// The metadata connection, reconnected if it was lost.
    async fn metadata(&self) -> Result<Arc<dyn Connection>, DbError> {
        let mut slot = self.metadata.lock().await;
        if let Some(connection) = slot.as_ref() {
            return Ok(Arc::clone(connection));
        }
        let connection = self.driver.connect(&self.config).await?;
        *slot = Some(Arc::clone(&connection));
        Ok(connection)
    }

    /// Drops a lost metadata connection so the next call reconnects.
    async fn check_metadata<T>(
        &self,
        connection: &Arc<dyn Connection>,
        result: Result<T, DbError>,
    ) -> Result<T, DbError> {
        if let Err(error) = &result
            && error.code == DbErrorCode::ConnectionLost
        {
            let mut slot = self.metadata.lock().await;
            if slot
                .as_ref()
                .is_some_and(|current| Arc::ptr_eq(current, connection))
            {
                *slot = None;
            }
            drop(slot);
            // Closing a lost connection only releases local resources.
            let _ = connection.close().await;
        }
        result
    }

    pub async fn schema_namespaces(&self) -> Result<Vec<Namespace>, DbError> {
        let connection = self.metadata().await?;
        let result = self.schema.namespaces(connection.list_namespaces()).await;
        self.check_metadata(&connection, result).await
    }

    pub async fn schema_objects(
        &self,
        namespace: &NamespaceRef,
    ) -> Result<Vec<ObjectSummary>, DbError> {
        let connection = self.metadata().await?;
        let result = self
            .schema
            .objects(namespace, connection.list_objects(namespace))
            .await;
        self.check_metadata(&connection, result).await
    }

    pub async fn schema_table(&self, table: &TableRef) -> Result<TableInfo, DbError> {
        let connection = self.metadata().await?;
        let result = self
            .schema
            .table(table, connection.describe_table(table))
            .await;
        self.check_metadata(&connection, result).await
    }

    pub async fn schema_completion(
        &self,
        namespace: &NamespaceRef,
    ) -> Result<CompletionSchema, DbError> {
        let connection = self.metadata().await?;
        let result = self
            .schema
            .completion(namespace, connection.completion_schema(namespace))
            .await;
        self.check_metadata(&connection, result).await
    }

    pub async fn schema_table_ddl(&self, table: &TableRef) -> Result<String, DbError> {
        let connection = self.metadata().await?;
        let result = self.schema.ddl(table, connection.table_ddl(table)).await;
        self.check_metadata(&connection, result).await
    }

    pub async fn default_namespace(&self) -> Result<Option<NamespaceRef>, DbError> {
        let connection = self.metadata().await?;
        let result = connection.default_namespace().await;
        self.check_metadata(&connection, result).await
    }

    /// Table statistics, read through the metadata connection and never cached: they change.
    pub async fn schema_table_stats(
        &self,
        table: &TableRef,
    ) -> Result<dbc_core::stats::TableStats, DbError> {
        let connection = self.metadata().await?;
        let result = connection.table_stats(table).await;
        self.check_metadata(&connection, result).await
    }

    /// The server's heaviest statements, read through the metadata connection.
    pub async fn query_stats(&self) -> Result<dbc_core::stats::QueryStats, DbError> {
        let connection = self.metadata().await?;
        let result = connection.query_stats().await;
        self.check_metadata(&connection, result).await
    }

    /// The plan for a schema edit, read through the metadata connection (D-042).
    pub async fn schema_edit_plan(&self, edit: &SchemaEdit) -> Result<SchemaPlan, DbError> {
        let connection = self.metadata().await?;
        let result = connection.plan_schema_edit(edit).await;
        self.check_metadata(&connection, result).await
    }

    /// A connection of its own for applying one schema edit, which the caller closes: a SQLite
    /// rebuild changes connection settings and can take long, so it neither uses nor blocks
    /// the metadata connection.
    pub async fn schema_edit_connection(&self) -> Result<Arc<dyn Connection>, DbError> {
        self.driver.connect(&self.config).await
    }

    /// Forgets all cached metadata: on refresh, and after DDL ran in this session.
    pub fn invalidate_schema(&self) {
        self.schema.clear();
    }

    /// The tunnel's loopback address, while the session has one.
    pub fn tunnel_addr(&self) -> Option<std::net::SocketAddr> {
        self.tunnel
            .lock()
            .ok()
            .and_then(|tunnel| tunnel.as_ref().map(Tunnel::local_addr))
    }

    /// The SSH connection under this session has dropped (task 3.8).
    pub fn tunnel_lost(&self) -> bool {
        self.tunnel
            .lock()
            .is_ok_and(|tunnel| tunnel.as_ref().is_some_and(Tunnel::is_lost))
    }

    /// Closes every tab connection, the metadata connection, then the tunnel.
    /// Reports the first error.
    async fn close(&self) -> Result<(), DbError> {
        let result = self.close_connections().await;
        let tunnel = self.tunnel.lock().ok().and_then(|mut slot| slot.take());
        crate::connect::discard(tunnel).await;
        result
    }

    async fn close_connections(&self) -> Result<(), DbError> {
        let tabs: Vec<_> = self.tabs.lock().await.drain().map(|(_, c)| c).collect();
        let mut first_error = None;
        for connection in tabs {
            if let Err(error) = connection.close().await {
                first_error.get_or_insert(error);
            }
        }
        let metadata = self.metadata.lock().await.take();
        if let Some(metadata) = metadata
            && let Err(error) = metadata.close().await
        {
            first_error.get_or_insert(error);
        }
        first_error.map_or(Ok(()), Err)
    }
}

#[derive(Default)]
pub struct SessionManager {
    sessions: RwLock<HashMap<String, Arc<Session>>>,
}

impl SessionManager {
    /// Connects the metadata connection (through `tunnel`, if given) and registers a new
    /// session. On failure the tunnel is closed.
    pub async fn open(
        &self,
        connection_id: &str,
        driver: Arc<dyn Driver>,
        config: ConnectionConfig,
        tunnel: Option<Tunnel>,
        query_timeout: Option<Duration>,
    ) -> Result<Arc<Session>, DbError> {
        let metadata = match driver.connect(&config).await {
            Ok(metadata) => metadata,
            Err(error) => {
                crate::connect::discard(tunnel).await;
                return Err(error);
            }
        };
        let info = driver.info();
        let session = Arc::new(Session {
            id: uuid::Uuid::new_v4().to_string(),
            connection_id: connection_id.to_owned(),
            kind: info.kind,
            capabilities: info.capabilities,
            read_only: config.read_only,
            dialect: driver.dialect(),
            driver,
            config,
            metadata: Mutex::new(Some(metadata)),
            schema: SchemaCache::default(),
            tabs: Mutex::new(HashMap::new()),
            running: std::sync::Mutex::new(HashSet::new()),
            tunnel: std::sync::Mutex::new(tunnel),
            transactions: std::sync::Mutex::new(HashMap::new()),
            tab_namespaces: std::sync::Mutex::new(HashMap::new()),
            query_timeout,
        });
        self.sessions
            .write()
            .await
            .insert(session.id.clone(), Arc::clone(&session));
        Ok(session)
    }

    pub async fn get(&self, session_id: &str) -> Result<Arc<Session>, AppError> {
        self.sessions
            .read()
            .await
            .get(session_id)
            .cloned()
            .ok_or_else(|| AppError::not_found("The session"))
    }

    pub async fn close(&self, session_id: &str) -> Result<(), AppError> {
        let session = self
            .sessions
            .write()
            .await
            .remove(session_id)
            .ok_or_else(|| AppError::not_found("The session"))?;
        session.close().await.map_err(AppError::from)
    }

    /// Closes every session opened from `connection_id` (used when a profile is deleted).
    pub async fn close_for_connection(&self, connection_id: &str) -> Result<(), AppError> {
        let ids: Vec<String> = self
            .sessions
            .read()
            .await
            .values()
            .filter(|s| s.connection_id == connection_id)
            .map(|s| s.id.clone())
            .collect();
        let mut first_error = None;
        for id in ids {
            if let Err(error) = self.close(&id).await {
                first_error.get_or_insert(error);
            }
        }
        first_error.map_or(Ok(()), Err)
    }

    pub async fn count(&self) -> usize {
        self.sessions.read().await.len()
    }
}

fn poisoned() -> DbError {
    DbError::new(
        DbErrorCode::Internal,
        "Session state is unavailable after a panic",
    )
}
