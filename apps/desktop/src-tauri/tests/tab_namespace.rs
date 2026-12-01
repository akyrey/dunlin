//! A tab's database (D-046), on SQLite, which has one database and cannot switch.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)] // test code

mod common;

use common::Fixture;
use dbc_core::schema::NamespaceRef;
use dunlin_lib::commands;
use dunlin_lib::ipc::{QueryExecuteArgs, SessionInfo, TabArgs, TabNamespaceArgs};

fn tab(session: &SessionInfo) -> TabArgs {
    TabArgs {
        session_id: session.session_id.clone(),
        tab_id: "a".into(),
    }
}

fn main_namespace() -> NamespaceRef {
    NamespaceRef {
        catalog: None,
        schema: Some("main".into()),
    }
}

#[tokio::test]
async fn a_connection_without_multiple_databases_refuses_to_switch() {
    // Arrange
    let fixture = Fixture::new();
    let session = fixture.session(false).await;
    let args = TabNamespaceArgs {
        session_id: session.session_id.clone(),
        tab_id: "a".into(),
        namespace: main_namespace(),
    };

    // Act
    let error = commands::tab_namespace_set(&fixture.state, args)
        .await
        .unwrap_err();

    // Assert
    assert!(!session.capabilities.multiple_databases);
    assert_eq!(error.code, "invalid_argument");
}

#[tokio::test]
async fn the_tab_namespace_is_the_profile_database_until_the_tab_connects() {
    // Arrange
    let fixture = Fixture::new();
    let session = fixture.session(false).await;

    // Act
    let before = commands::tab_namespace(&fixture.state, tab(&session))
        .await
        .unwrap();
    commands::query_execute(
        &fixture.state,
        QueryExecuteArgs {
            session_id: session.session_id.clone(),
            tab_id: "a".into(),
            sql: "SELECT 1".into(),
            row_limit: 10,
            confirmed: None,
        },
    )
    .await
    .unwrap();
    let after = commands::tab_namespace(&fixture.state, tab(&session))
        .await
        .unwrap();

    // Assert
    assert_eq!(before, None);
    assert_eq!(after, Some(main_namespace()));
}

#[tokio::test]
async fn an_unknown_session_is_not_found() {
    // Arrange
    let fixture = Fixture::new();
    let args = TabArgs {
        session_id: "missing".into(),
        tab_id: "a".into(),
    };

    // Act
    let error = commands::tab_namespace(&fixture.state, args)
        .await
        .unwrap_err();

    // Assert
    assert_eq!(error.code, "not_found");
}
