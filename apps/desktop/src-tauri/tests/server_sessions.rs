//! Server sessions through the commands (task 11.20), with a fake driver: the app's own
//! sessions are marked and cannot be ended, read-only connections end nothing.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)] // test code

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use dbc_core::DbError;
use dbc_core::dialect::Dialect;
use dbc_core::driver::{
    CancelHandle, Capabilities, Connection, ConnectionConfig, Driver, DriverInfo, DriverKind,
    EndpointKind,
};
use dbc_core::result::{ExecuteOptions, StatementOutcome};
use dbc_core::server_sessions::{EndSession, ServerSession};
use dbc_driver_postgres::PostgresDialect;
use dbc_store::{ConnectionDraft, MemorySecretStore, TlsSettings};
use dunlin_lib::commands;
use dunlin_lib::ipc::{
    ConnectionIdArgs, ConnectionSaveArgs, QueryExecuteArgs, ServerSessionEndArgs, SessionIdArgs,
    SessionInfo,
};
use dunlin_lib::registry::DriverRegistry;
use dunlin_lib::state::AppState;
use tempfile::TempDir;

/// Another client's session, always listed.
const FOREIGN: &str = "900";

/// Every connection gets the next id; the server lists them all plus `FOREIGN`.
#[derive(Default)]
struct FakeServer {
    connects: AtomicUsize,
    ended: Mutex<Vec<(String, EndSession)>>,
}

struct FakeDriver(Arc<FakeServer>);

struct FakeConnection {
    id: String,
    server: Arc<FakeServer>,
}

struct NoCancel;

#[async_trait]
impl CancelHandle for NoCancel {
    async fn cancel(&self) -> Result<(), DbError> {
        Ok(())
    }
}

#[async_trait]
impl Driver for FakeDriver {
    fn info(&self) -> DriverInfo {
        DriverInfo {
            kind: DriverKind::Postgres,
            label: "Fake".into(),
            endpoint: EndpointKind::Tcp,
            default_port: Some(5432),
            tls_modes: Vec::new(),
            capabilities: Capabilities {
                server_sessions: true,
                ..Default::default()
            },
            options: Vec::new(),
        }
    }

    fn dialect(&self) -> Arc<dyn Dialect> {
        Arc::new(PostgresDialect)
    }

    async fn connect(&self, _: &ConnectionConfig) -> Result<Arc<dyn Connection>, DbError> {
        let id = self.0.connects.fetch_add(1, Ordering::SeqCst) + 1;
        Ok(Arc::new(FakeConnection {
            id: id.to_string(),
            server: Arc::clone(&self.0),
        }))
    }
}

#[async_trait]
impl Connection for FakeConnection {
    async fn ping(&self) -> Result<(), DbError> {
        Ok(())
    }
    async fn server_version(&self) -> Result<String, DbError> {
        Ok("Fake 1".into())
    }
    async fn execute(&self, _: &str, _: &ExecuteOptions) -> Result<StatementOutcome, DbError> {
        Ok(StatementOutcome::Affected { rows: 0 })
    }
    fn cancel_handle(&self) -> Arc<dyn CancelHandle> {
        Arc::new(NoCancel)
    }
    fn server_session_id(&self) -> Option<String> {
        Some(self.id.clone())
    }
    async fn server_sessions(&self) -> Result<Vec<ServerSession>, DbError> {
        let count = self.server.connects.load(Ordering::SeqCst);
        let ids = (1..=count)
            .map(|i| i.to_string())
            .chain([FOREIGN.to_owned()]);
        Ok(ids
            .map(|id| ServerSession {
                id,
                query: Some("SELECT 1".into()),
                ..Default::default()
            })
            .collect())
    }
    async fn end_session(&self, id: &str, how: EndSession) -> Result<(), DbError> {
        self.server.ended.lock().unwrap().push((id.to_owned(), how));
        Ok(())
    }
    async fn close(&self) -> Result<(), DbError> {
        Ok(())
    }
}

struct Fixture {
    _dir: TempDir,
    state: AppState,
    server: Arc<FakeServer>,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let server = Arc::new(FakeServer::default());
        let registry = DriverRegistry::with(vec![Arc::new(FakeDriver(Arc::clone(&server)))]);
        let state = AppState::with_registry(
            &dir.path().join("store.db"),
            Arc::new(MemorySecretStore::default()),
            registry,
        )
        .unwrap();
        Self {
            _dir: dir,
            state,
            server,
        }
    }

    async fn open(&self, read_only: bool) -> SessionInfo {
        let profile = ConnectionDraft {
            id: None,
            name: "prod".into(),
            driver: DriverKind::Postgres,
            color: None,
            read_only,
            host: Some("db.example.com".into()),
            port: None,
            database: None,
            user: None,
            file_path: None,
            options: BTreeMap::new(),
            tls: TlsSettings::default(),
            ssh: None,
            always_preview: false,
            folder: None,
            query_timeout_secs: None,
        };
        let saved = commands::connection_save(
            &self.state,
            ConnectionSaveArgs {
                profile,
                secrets: None,
            },
        )
        .await
        .unwrap();
        let args = ConnectionIdArgs {
            connection_id: saved.id,
        };
        commands::session_open(&self.state, args).await.unwrap()
    }

    async fn end(&self, session: &SessionInfo, id: &str) -> Result<(), String> {
        let args = ServerSessionEndArgs {
            session_id: session.session_id.clone(),
            server_session_id: id.into(),
            how: EndSession::Terminate,
        };
        commands::server_session_end(&self.state, args)
            .await
            .map_err(|e| e.code)
    }
}

#[tokio::test]
async fn lists_the_server_sessions_with_the_apps_own_marked() {
    let fixture = Fixture::new();
    let session = fixture.open(false).await;
    let run = QueryExecuteArgs {
        session_id: session.session_id.clone(),
        tab_id: "tab-1".into(),
        sql: "SELECT 1".into(),
        row_limit: 10,
        confirmed: None,
    };
    commands::query_execute(&fixture.state, run).await.unwrap();

    let listed = commands::server_sessions(
        &fixture.state,
        SessionIdArgs {
            session_id: session.session_id.clone(),
        },
    )
    .await
    .unwrap();

    let own: Vec<(&str, bool)> = listed.iter().map(|s| (s.id.as_str(), s.own)).collect();
    assert_eq!(own, [("1", true), ("2", true), (FOREIGN, false)]);
}

#[tokio::test]
async fn ends_another_session_but_refuses_its_own() {
    let fixture = Fixture::new();
    let session = fixture.open(false).await;

    let own = fixture.end(&session, "1").await;
    let other = fixture.end(&session, FOREIGN).await;

    assert_eq!(own.err().as_deref(), Some("invalid_argument"));
    assert_eq!(other, Ok(()));
    assert_eq!(
        *fixture.server.ended.lock().unwrap(),
        [(FOREIGN.to_owned(), EndSession::Terminate)]
    );
}

#[tokio::test]
async fn read_only_connections_end_nothing() {
    let fixture = Fixture::new();
    let session = fixture.open(true).await;

    let result = fixture.end(&session, FOREIGN).await;

    assert_eq!(result.err().as_deref(), Some("read_only"));
    assert!(fixture.server.ended.lock().unwrap().is_empty());
}
