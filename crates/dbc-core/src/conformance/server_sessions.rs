//! Conformance group "server sessions" (task 11.20): listing the server's sessions, cancelling
//! another session's statement and disconnecting it.

use super::{CANCEL_DEADLINE, CANCEL_RETRY, Failure, Harness, ensure, fail};
use crate::DbErrorCode;
use crate::driver::Connection;
use crate::result::ExecuteOptions;
use crate::server_sessions::EndSession;

/// An id no server hands out this early.
const UNKNOWN_ID: &str = "2147483000";

pub async fn server_sessions_group(harness: &dyn Harness) -> Result<(), Failure> {
    let driver = harness.driver();
    if !driver.info().capabilities.server_sessions {
        return Ok(());
    }
    let config = harness.database(false).await;
    let connect = || async {
        driver
            .connect(&config)
            .await
            .map_err(|e| fail("sessions connect", e.to_string()))
    };
    let (watcher, victim) = (connect().await?, connect().await?);
    let victim_id = victim
        .server_session_id()
        .ok_or_else(|| fail("sessions id", "no server session id"))?;
    let listed = watcher
        .server_sessions()
        .await
        .map_err(|e| fail("sessions list", e.to_string()))?;
    ensure(
        listed.iter().any(|s| s.id == victim_id),
        "sessions list",
        format!("{victim_id} is not in {:?}", ids(&listed)),
    )?;
    cancel_other(harness, watcher.as_ref(), victim.as_ref(), &victim_id).await?;
    for bad in ["not a number", UNKNOWN_ID] {
        ensure(
            watcher.end_session(bad, EndSession::Cancel).await.is_err(),
            "sessions unknown id",
            format!("ending {bad:?} succeeded"),
        )?;
    }
    watcher
        .end_session(&victim_id, EndSession::Terminate)
        .await
        .map_err(|e| fail("sessions terminate", e.to_string()))?;
    tokio::time::sleep(CANCEL_RETRY).await;
    let after = victim.execute("SELECT 1", &ExecuteOptions::default()).await;
    ensure(
        after.is_err(),
        "sessions terminate",
        "the terminated session still runs statements",
    )?;
    watcher
        .close()
        .await
        .map_err(|e| fail("sessions close", e.to_string()))
}

fn ids(sessions: &[crate::server_sessions::ServerSession]) -> Vec<&str> {
    sessions.iter().map(|s| s.id.as_str()).collect()
}

/// The victim's slow statement stops early when another connection cancels it, and the victim
/// stays connected. It ends `Cancelled`, or with a result on MySQL: a `SLEEP()` killed from
/// another session returns 1 instead of failing.
async fn cancel_other(
    harness: &dyn Harness,
    watcher: &dyn Connection,
    victim: &dyn Connection,
    victim_id: &str,
) -> Result<(), Failure> {
    let statement = harness.slow_statement();
    let options = ExecuteOptions::default();
    let run = victim.execute(&statement, &options);
    tokio::pin!(run);
    let deadline = tokio::time::Instant::now() + CANCEL_DEADLINE * 5;
    let outcome = loop {
        tokio::select! {
            outcome = &mut run => break outcome,
            () = tokio::time::sleep(CANCEL_RETRY) => {}
        }
        if tokio::time::Instant::now() >= deadline {
            return Err(fail("sessions cancel", "the statement was not cancelled"));
        }
        // Cancelling before the statement starts may be a no-op, so keep trying. Each call is
        // awaited to its end, never dropped part way: a dropped call can leave its reply unread
        // on the watcher's connection, and the watcher's next call would read that reply.
        watcher
            .end_session(victim_id, EndSession::Cancel)
            .await
            .map_err(|e| fail("sessions cancel", e.to_string()))?;
    };
    let code = outcome.err().map(|e| e.code);
    ensure(
        matches!(code, None | Some(DbErrorCode::Cancelled)),
        "sessions cancel",
        format!("got {code:?}"),
    )?;
    let after = victim.execute("SELECT 1", &ExecuteOptions::default()).await;
    ensure(
        after.is_ok(),
        "sessions cancel",
        format!("victim unusable afterwards: {after:?}"),
    )
}
