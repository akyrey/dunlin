//! The connection's query timeout (task 11.19), through the commands: on SQLite, and on
//! PostgreSQL with a sleeping query (`cargo test -p dunlin --test query_timeout -- --ignored`).
#![allow(clippy::unwrap_used, clippy::expect_used)] // test code

mod common;

use std::time::{Duration, Instant};

use common::{Fixture, draft};
use dbc_core::driver::DriverKind;
use dbc_store::{ConnectionDraft, TlsSettings};
use dunlin_lib::commands;
use dunlin_lib::ipc::{
    ConnectionIdArgs, ConnectionSaveArgs, ConnectionSecrets, QueryExecuteArgs, SessionInfo,
};
use testcontainers_modules::postgres::Postgres;
use testcontainers_modules::testcontainers::ImageExt;
use testcontainers_modules::testcontainers::runners::AsyncRunner;

const INFINITE: &str =
    "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT count(*) FROM c";

async fn timed_session(fixture: &Fixture, secs: Option<u32>) -> SessionInfo {
    let profile = ConnectionDraft {
        query_timeout_secs: secs,
        ..draft(&fixture.database())
    };
    let saved = commands::connection_save(
        &fixture.state,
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
    commands::session_open(&fixture.state, args).await.unwrap()
}

#[tokio::test]
async fn a_statement_past_the_timeout_is_cancelled_and_the_tab_still_works() {
    let fixture = Fixture::new();
    let session = timed_session(&fixture, Some(1)).await;
    let started = Instant::now();

    let result = fixture.run(&session, INFINITE).await;

    assert_eq!(result.err().as_deref(), Some("query_timed_out"));
    assert!(started.elapsed() >= Duration::from_secs(1));
    assert!(started.elapsed() < Duration::from_secs(10));
    assert!(fixture.run(&session, "SELECT 1").await.is_ok());
}

#[tokio::test]
async fn a_quick_statement_is_untouched_by_the_timeout() {
    let fixture = Fixture::new();
    let session = timed_session(&fixture, Some(30)).await;

    let result = fixture
        .run(&session, "SELECT count(*) FROM customers")
        .await;

    assert!(result.is_ok());
}

#[tokio::test]
async fn a_timeout_outside_the_allowed_range_is_refused() {
    let fixture = Fixture::new();
    for secs in [0, 86_401] {
        let profile = ConnectionDraft {
            query_timeout_secs: Some(secs),
            ..draft(&fixture.database())
        };
        let saved = commands::connection_save(
            &fixture.state,
            ConnectionSaveArgs {
                profile,
                secrets: None,
            },
        )
        .await;

        assert_eq!(
            saved.err().map(|e| e.code).as_deref(),
            Some("invalid_argument"),
            "{secs}"
        );
    }
}

#[tokio::test]
#[ignore = "needs Docker"]
async fn a_sleeping_postgres_query_is_cancelled_on_the_server() {
    let container = Postgres::default()
        .with_tag("18-alpine")
        .start()
        .await
        .unwrap();
    let port = container.get_host_port_ipv4(5432).await.unwrap();
    let fixture = Fixture::new();
    let profile = ConnectionDraft {
        driver: DriverKind::Postgres,
        host: Some("127.0.0.1".into()),
        port: Some(port),
        database: Some("postgres".into()),
        user: Some("postgres".into()),
        file_path: None,
        tls: TlsSettings::default(),
        query_timeout_secs: Some(1),
        ..draft(&fixture.database())
    };
    let secrets = ConnectionSecrets {
        db_password: Some(Some("postgres".into())),
        ..Default::default()
    };
    let saved = commands::connection_save(
        &fixture.state,
        ConnectionSaveArgs {
            profile,
            secrets: Some(secrets),
        },
    )
    .await
    .unwrap();
    let session = commands::session_open(
        &fixture.state,
        ConnectionIdArgs {
            connection_id: saved.id,
        },
    )
    .await
    .unwrap();
    let run = |sql: &str| QueryExecuteArgs {
        session_id: session.session_id.clone(),
        tab_id: "t".into(),
        sql: sql.into(),
        row_limit: 10,
        confirmed: None,
    };
    let started = Instant::now();

    let result = commands::query_execute(&fixture.state, run("SELECT pg_sleep(30)")).await;

    assert_eq!(
        result.err().map(|e| e.code).as_deref(),
        Some("query_timed_out")
    );
    assert!(started.elapsed() < Duration::from_secs(10));
    assert!(
        commands::query_execute(&fixture.state, run("SELECT 1"))
            .await
            .is_ok()
    );
}
