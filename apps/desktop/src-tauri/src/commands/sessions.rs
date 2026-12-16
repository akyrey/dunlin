use std::time::Duration;

use dbc_store::ConnectionDraft;

use crate::connect::{self, connect_error};
use crate::error::AppError;
use dbc_core::schema::NamespaceRef;

use crate::ipc::{
    ConnectionIdArgs, ConnectionSecrets, SessionIdArgs, SessionInfo, SessionWritesArgs, TabArgs,
    TabNamespaceArgs,
};
use crate::session::Session;
use crate::state::AppState;

/// Opens the tunnel (if any), then the session's metadata connection through it.
pub async fn session_open(
    state: &AppState,
    args: ConnectionIdArgs,
) -> Result<SessionInfo, AppError> {
    let id = args.connection_id.clone();
    let saved = state
        .with_store(move |store| Ok(store.get_connection(&id)?))
        .await?;
    let driver = state.registry.get(saved.driver)?;
    let secrets = connect::resolve_secrets(
        state,
        Some(&saved.id),
        &saved.saved_secrets,
        &ConnectionSecrets::default(),
    )
    .await?;
    let query_timeout = saved
        .query_timeout_secs
        .map(|secs| Duration::from_secs(u64::from(secs)));
    let draft = ConnectionDraft::from(saved);
    let prepared = connect::prepare(state, &draft, &driver.info(), &secrets).await?;
    let session = state
        .sessions
        .open(
            &args.connection_id,
            driver,
            prepared.config,
            prepared.tunnel,
            query_timeout,
        )
        .await
        .map_err(connect_error)?;
    session_info(&session).await
}

async fn session_info(session: &Session) -> Result<SessionInfo, AppError> {
    Ok(SessionInfo {
        session_id: session.id.clone(),
        connection_id: session.connection_id.clone(),
        driver: session.kind,
        capabilities: session.capabilities,
        read_only: session.read_only,
        default_namespace: session.default_namespace().await.map_err(AppError::from)?,
    })
}

/// Unlocks writes on a read-only connection for this session only, or locks them again
/// (task 11.22). Both reconnect; nothing is saved, so a new session is read-only again.
pub async fn session_writes_set(
    state: &AppState,
    args: SessionWritesArgs,
) -> Result<SessionInfo, AppError> {
    let session = state.sessions.get(&args.session_id).await?;
    let id = session.connection_id.clone();
    let saved = state
        .with_store(move |store| Ok(store.get_connection(&id)?))
        .await?;
    if !saved.read_only {
        return Err(AppError::invalid(
            "This connection is not read-only; there is nothing to unlock",
        ));
    }
    let reopened = state
        .sessions
        .reopen(&args.session_id, !args.unlocked)
        .await?;
    session_info(&reopened).await
}

pub async fn session_close(state: &AppState, args: SessionIdArgs) -> Result<(), AppError> {
    state.sessions.close(&args.session_id).await
}

pub async fn tab_close(state: &AppState, args: TabArgs) -> Result<(), AppError> {
    let session = state.sessions.get(&args.session_id).await?;
    session
        .close_tab(&args.tab_id)
        .await
        .map_err(AppError::from)
}

/// Makes a database the tab's own (D-046): `USE` on its connection, again after a reconnect.
pub async fn tab_namespace_set(state: &AppState, args: TabNamespaceArgs) -> Result<(), AppError> {
    let session = state.sessions.get(&args.session_id).await?;
    if !session.capabilities.multiple_databases {
        return Err(AppError::invalid("This connection cannot switch databases"));
    }
    if args.namespace.schema.as_deref().is_none_or(str::is_empty) {
        return Err(AppError::invalid("Choose a database"));
    }
    match session.use_namespace(&args.tab_id, args.namespace).await {
        Ok(()) => Ok(()),
        Err(_) if session.tunnel_lost() => {
            Err(super::queries::tunnel_lost(state, &session.id).await)
        }
        Err(error) => Err(AppError::from(error)),
    }
}

/// The tab's current database, which a `USE` statement it ran may have changed.
pub async fn tab_namespace(
    state: &AppState,
    args: TabArgs,
) -> Result<Option<NamespaceRef>, AppError> {
    let session = state.sessions.get(&args.session_id).await?;
    session
        .tab_namespace(&args.tab_id)
        .await
        .map_err(AppError::from)
}
