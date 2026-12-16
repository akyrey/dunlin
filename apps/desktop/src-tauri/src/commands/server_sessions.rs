//! The server's sessions: list them, cancel or disconnect another one (task 11.20).

use dbc_core::DbError;
use dbc_core::server_sessions::ServerSession;

use super::schema::finish;
use crate::error::AppError;
use crate::ipc::{ServerSessionEndArgs, SessionIdArgs};
use crate::state::AppState;

pub async fn server_sessions(
    state: &AppState,
    args: SessionIdArgs,
) -> Result<Vec<ServerSession>, AppError> {
    let session = state.sessions.get(&args.session_id).await?;
    if !session.capabilities.server_sessions {
        return Err(AppError::from(DbError::unsupported("server sessions")));
    }
    let result = session.server_sessions().await;
    finish(state, &session, result).await
}

/// Refused on read-only connections, since it changes the server, and for the app's own
/// sessions, which the user ends by closing tabs or the connection.
pub async fn server_session_end(
    state: &AppState,
    args: ServerSessionEndArgs,
) -> Result<(), AppError> {
    let session = state.sessions.get(&args.session_id).await?;
    if !session.capabilities.server_sessions {
        return Err(AppError::from(DbError::unsupported("server sessions")));
    }
    if session.read_only {
        return Err(AppError::new(
            "read_only",
            "This connection is read-only; ending another session changes the server",
        ));
    }
    if session
        .own_server_session_ids()
        .await
        .contains(&args.server_session_id)
    {
        return Err(AppError::invalid(
            "This is one of Dunlin's own sessions; close its tab or the connection instead",
        ));
    }
    let result = session
        .end_server_session(&args.server_session_id, args.how)
        .await;
    finish(state, &session, result).await
}
