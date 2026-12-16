//! Other sessions on the server, from `pg_stat_activity` (task 11.20).

use dbc_core::server_sessions::{EndSession, ServerSession, numeric_id};
use dbc_core::{DbError, DbErrorCode};
use tokio_postgres::Client;

use crate::introspect::{get, query};

/// Client backends only: background workers and the checkpointer cannot be ended.
pub(crate) async fn list(client: &Client) -> Result<Vec<ServerSession>, DbError> {
    let rows = query(
        client,
        "SELECT pid::text, usename::text, datname::text, \
                CASE WHEN client_port IS NULL OR client_port < 0 THEN client_addr::text \
                     ELSE host(client_addr) || ':' || client_port END, \
                state, \
                floor(extract(epoch FROM now() - state_change))::bigint, \
                query \
         FROM pg_stat_activity WHERE backend_type = 'client backend' ORDER BY pid",
        &[],
    )
    .await?;
    rows.iter()
        .map(|row| {
            let seconds: Option<i64> = get(row, 5)?;
            Ok(ServerSession {
                id: get(row, 0)?,
                user: get(row, 1)?,
                database: get(row, 2)?,
                client: get(row, 3)?,
                state: get(row, 4)?,
                seconds: seconds.and_then(|s| u64::try_from(s).ok()),
                query: get::<Option<String>>(row, 6)?.filter(|q| !q.is_empty()),
                own: false,
            })
        })
        .collect()
}

/// `pg_cancel_backend` or `pg_terminate_backend`, with the pid bound.
pub(crate) async fn end(client: &Client, id: &str, how: EndSession) -> Result<(), DbError> {
    let pid = i32::try_from(numeric_id(id)?)
        .map_err(|_| DbError::new(DbErrorCode::Execution, "No such server session"))?;
    let sql = match how {
        EndSession::Cancel => "SELECT pg_cancel_backend($1)",
        EndSession::Terminate => "SELECT pg_terminate_backend($1)",
    };
    let rows = query(client, sql, &[&pid]).await?;
    let signalled: Option<bool> = match rows.first() {
        Some(row) => get(row, 0)?,
        None => None,
    };
    if signalled == Some(true) {
        Ok(())
    } else {
        Err(DbError::new(
            DbErrorCode::Execution,
            format!("Session {pid} no longer exists"),
        ))
    }
}

/// This connection's backend pid, as `ServerSession::id` gives it.
pub(crate) async fn own_id(client: &Client) -> Result<String, DbError> {
    let rows = query(client, "SELECT pg_backend_pid()::text", &[]).await?;
    match rows.first() {
        Some(row) => get(row, 0),
        None => Err(DbError::new(
            DbErrorCode::Internal,
            "pg_backend_pid returned no row",
        )),
    }
}
