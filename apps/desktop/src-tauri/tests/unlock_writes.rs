//! Unlocking writes on a read-only connection for one session (task 11.22).
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::Fixture;
use dunlin_lib::commands;
use dunlin_lib::ipc::{ConnectionIdArgs, SessionInfo, SessionWritesArgs, TransactionModeArgs};

const INSERT: &str = "INSERT INTO event_log (message) VALUES ('x')";

async fn set_writes(
    fixture: &Fixture,
    session: &SessionInfo,
    unlocked: bool,
) -> Result<SessionInfo, String> {
    let args = SessionWritesArgs {
        session_id: session.session_id.clone(),
        unlocked,
    };
    commands::session_writes_set(&fixture.state, args)
        .await
        .map_err(|e| e.code)
}

#[tokio::test]
async fn unlocking_allows_writes_until_locked_again() {
    let fixture = Fixture::new();
    let session = fixture.session(true).await;
    assert_eq!(
        fixture.run(&session, INSERT).await.err().as_deref(),
        Some("read_only")
    );

    let unlocked = set_writes(&fixture, &session, true).await.unwrap();
    assert!(!unlocked.read_only);
    assert_eq!(unlocked.session_id, session.session_id);
    assert!(fixture.run(&unlocked, INSERT).await.is_ok());

    let locked = set_writes(&fixture, &unlocked, false).await.unwrap();
    assert!(locked.read_only);
    assert_eq!(
        fixture.run(&locked, INSERT).await.err().as_deref(),
        Some("read_only")
    );
}

#[tokio::test]
async fn the_unlock_is_never_saved() {
    let fixture = Fixture::new();
    let session = fixture.session(true).await;
    set_writes(&fixture, &session, true).await.unwrap();

    // A new session of the same connection, as after a restart, is read-only again.
    commands::session_close(
        &fixture.state,
        dunlin_lib::ipc::SessionIdArgs {
            session_id: session.session_id.clone(),
        },
    )
    .await
    .unwrap();
    let reopened = commands::session_open(
        &fixture.state,
        ConnectionIdArgs {
            connection_id: session.connection_id.clone(),
        },
    )
    .await
    .unwrap();

    assert!(reopened.read_only);
    assert_eq!(
        fixture.run(&reopened, INSERT).await.err().as_deref(),
        Some("read_only")
    );
}

#[tokio::test]
async fn a_connection_that_is_not_read_only_has_nothing_to_unlock() {
    let fixture = Fixture::new();
    let session = fixture.session(false).await;

    assert_eq!(
        set_writes(&fixture, &session, true).await.err().as_deref(),
        Some("invalid_argument")
    );
}

#[tokio::test]
async fn an_open_transaction_must_end_before_locking() {
    let fixture = Fixture::new();
    let session = fixture.session(true).await;
    let unlocked = set_writes(&fixture, &session, true).await.unwrap();
    commands::transaction_mode_set(
        &fixture.state,
        TransactionModeArgs {
            session_id: unlocked.session_id.clone(),
            tab_id: "tab-1".into(),
            manual: true,
        },
    )
    .await
    .unwrap();
    fixture.run(&unlocked, INSERT).await.unwrap();

    let refused = set_writes(&fixture, &unlocked, false).await;

    assert_eq!(refused.err().as_deref(), Some("invalid_argument"));
    // Still unlocked, and the transaction is still there to commit.
    assert!(fixture.run(&unlocked, "COMMIT").await.is_ok());
    assert!(
        set_writes(&fixture, &unlocked, false)
            .await
            .unwrap()
            .read_only
    );
    let mode = commands::transaction_status(
        &fixture.state,
        dunlin_lib::ipc::TabArgs {
            session_id: unlocked.session_id.clone(),
            tab_id: "tab-1".into(),
        },
    )
    .await
    .unwrap();
    assert!(
        mode.manual,
        "the tab keeps its manual mode across the reconnect"
    );
    assert!(!mode.open);
}
