//! Other sessions on the server, from `information_schema.PROCESSLIST` (task 11.20).

use dbc_core::server_sessions::{EndSession, ServerSession, numeric_id};
use dbc_core::{DbError, DbErrorCode};
use mysql_async::Conn;
use mysql_async::prelude::Queryable;

use crate::errors::map_error;
use crate::introspect::{rows, text};

/// MySQL's own daemon threads (the event scheduler) have no host and cannot be ended.
pub(crate) async fn list(conn: &mut Conn) -> Result<Vec<ServerSession>, DbError> {
    let found = rows(
        conn,
        "SELECT ID, USER, DB, HOST, COMMAND, TIME, INFO \
         FROM information_schema.PROCESSLIST \
         WHERE COMMAND <> 'Daemon' ORDER BY ID",
        Vec::new(),
    )
    .await?;
    Ok(found
        .iter()
        .filter_map(|row| {
            Some(ServerSession {
                id: text(row, 0)?,
                user: text(row, 1),
                database: text(row, 2),
                client: text(row, 3).filter(|h| !h.is_empty()),
                state: text(row, 4),
                seconds: text(row, 5).and_then(|t| t.parse().ok()),
                query: text(row, 6).filter(|q| !q.is_empty()),
                own: false,
            })
        })
        .collect())
}

/// `KILL QUERY id` or `KILL id`. `KILL` takes no parameter, so the id is parsed as an unsigned
/// integer and rendered as one; it is never taken as text. The session is looked up first, so a
/// session that has gone is reported the way PostgreSQL's is, not as the server's
/// "Unknown thread id".
pub(crate) async fn end(conn: &mut Conn, id: &str, how: EndSession) -> Result<(), DbError> {
    let id = numeric_id(id)?;
    let found = rows(
        conn,
        "SELECT ID FROM information_schema.PROCESSLIST WHERE ID = ?",
        vec![id.to_string()],
    )
    .await?;
    if found.is_empty() {
        return Err(DbError::new(
            DbErrorCode::Execution,
            format!("Session {id} no longer exists"),
        ));
    }
    let sql = match how {
        EndSession::Cancel => format!("KILL QUERY {id}"),
        EndSession::Terminate => format!("KILL {id}"),
    };
    conn.query_drop(sql).await.map_err(|e| map_error(&e))
}
