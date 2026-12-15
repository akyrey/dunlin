//! The connection's query timeout (task 11.19): the session, not the driver, cancels an editor
//! run or a table page that is still running when the timer expires.

use std::future::Future;
use std::sync::Arc;
use std::time::Duration;

use dbc_core::driver::Connection;
use dbc_core::{DbError, DbErrorCode};

use super::Session;

impl Session {
    /// Like [`Session::on_tab`], but cancelled through the driver once the connection's query
    /// timeout expires. Exports, imports and Explain analyze use `on_tab` and are exempt.
    pub async fn on_tab_timed<T, F, Fut>(&self, tab_id: &str, work: F) -> Result<T, DbError>
    where
        F: FnOnce(Arc<dyn Connection>) -> Fut,
        Fut: Future<Output = Result<T, DbError>>,
    {
        let Some(limit) = self.query_timeout else {
            return self.on_tab(tab_id, work).await;
        };
        self.on_tab(tab_id, |connection| {
            let cancel = connection.cancel_handle();
            within(
                limit,
                work(connection),
                async move { cancel.cancel().await },
            )
        })
        .await
    }
}

/// Runs `work`; if it has not finished after `limit`, calls `cancel` and waits for `work` to
/// stop. A statement that ends cancelled after the timer fired becomes `QueryTimedOut`.
pub(super) async fn within<T, W, C>(limit: Duration, work: W, cancel: C) -> Result<T, DbError>
where
    W: Future<Output = Result<T, DbError>>,
    C: Future<Output = Result<(), DbError>>,
{
    tokio::pin!(work);
    tokio::select! {
        outcome = &mut work => return outcome,
        () = tokio::time::sleep(limit) => {}
    }
    if let Err(error) = cancel.await {
        tracing::warn!(
            code = error.code.as_str(),
            "cancelling a timed-out query failed"
        );
    }
    match work.await {
        Err(error) if error.code == DbErrorCode::Cancelled => Err(timed_out(limit)),
        other => other,
    }
}

pub(super) fn timed_out(limit: Duration) -> DbError {
    let secs = limit.as_secs();
    let unit = if secs == 1 { "second" } else { "seconds" };
    DbError::new(
        DbErrorCode::QueryTimedOut,
        format!("The query was cancelled after {secs} {unit}, the connection's query timeout"),
    )
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicBool, Ordering};

    use super::*;

    const LIMIT: Duration = Duration::from_secs(5);

    fn cancelled() -> DbError {
        DbError::new(
            DbErrorCode::Cancelled,
            "canceling statement due to user request",
        )
    }

    #[tokio::test(start_paused = true)]
    async fn a_quick_statement_is_returned_as_is() {
        let outcome = within(LIMIT, async { Ok(7) }, async { Ok(()) }).await;

        assert_eq!(outcome, Ok(7));
    }

    #[tokio::test(start_paused = true)]
    async fn a_slow_statement_is_cancelled_and_reported_as_timed_out() {
        let fired = Arc::new(tokio::sync::Notify::new());
        let was_cancelled = Arc::new(AtomicBool::new(false));
        let work = {
            let fired = Arc::clone(&fired);
            async move {
                fired.notified().await;
                Err::<u8, _>(cancelled())
            }
        };
        let cancel = {
            let was_cancelled = Arc::clone(&was_cancelled);
            async move {
                was_cancelled.store(true, Ordering::SeqCst);
                fired.notify_one();
                Ok(())
            }
        };

        let outcome = within(LIMIT, work, cancel).await;

        assert!(was_cancelled.load(Ordering::SeqCst));
        let error = outcome.unwrap_err();
        assert_eq!(error.code, DbErrorCode::QueryTimedOut);
        assert!(error.message.contains("after 5 seconds"));
    }

    #[tokio::test(start_paused = true)]
    async fn a_statement_that_finishes_despite_the_cancel_keeps_its_result() {
        let work = async {
            tokio::time::sleep(LIMIT * 2).await;
            Ok(1)
        };

        let outcome = within(LIMIT, work, async { Ok(()) }).await;

        assert_eq!(outcome, Ok(1));
    }

    #[tokio::test(start_paused = true)]
    async fn another_error_after_the_timer_is_kept() {
        let work = async {
            tokio::time::sleep(LIMIT * 2).await;
            Err::<u8, _>(DbError::new(DbErrorCode::ConnectionLost, "gone"))
        };

        let outcome = within(LIMIT, work, async { Ok(()) }).await;

        assert_eq!(outcome.unwrap_err().code, DbErrorCode::ConnectionLost);
    }

    #[test]
    fn one_second_is_singular() {
        assert!(
            timed_out(Duration::from_secs(1))
                .message
                .contains("after 1 second,")
        );
    }
}
