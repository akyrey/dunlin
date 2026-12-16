//! Other sessions on the server (task 11.20): listing them and ending one.

use serde::{Deserialize, Serialize};

use crate::error::{DbError, DbErrorCode};

/// One session the server reports. Every field but `id` is what the server says, when it does.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ServerSession {
    /// PostgreSQL's backend pid or MySQL's connection id, as text.
    pub id: String,
    pub user: Option<String>,
    pub database: Option<String>,
    /// The client's address, with its port where the server gives one.
    pub client: Option<String>,
    /// `active`, `idle`, ... (PostgreSQL) or the command, such as `Query` or `Sleep` (MySQL).
    pub state: Option<String>,
    /// How long the session has been in this state.
    #[cfg_attr(feature = "ts", ts(type = "number | null"))]
    pub seconds: Option<u64>,
    /// The running or last statement, as the server's text. Never logged.
    pub query: Option<String>,
    /// One of this app's own connections; the app refuses to end it.
    pub own: bool,
}

/// How to end a server session.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum EndSession {
    /// Stop its running statement; the session stays connected.
    Cancel,
    /// Disconnect it.
    Terminate,
}

/// A session id as the unsigned integer both servers use; anything else is refused, so it can
/// be rendered into `KILL` safely.
pub fn numeric_id(id: &str) -> Result<u64, DbError> {
    id.parse::<u64>().map_err(|_| {
        DbError::new(
            DbErrorCode::Execution,
            format!("{id:?} is not a server session id"),
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_unsigned_integers_are_session_ids() {
        assert_eq!(numeric_id("4242").ok(), Some(4242));
        for bad in [
            "",
            "-1",
            "1; DROP TABLE t",
            "1 ",
            "0x10",
            "99999999999999999999",
        ] {
            assert!(numeric_id(bad).is_err(), "{bad:?}");
        }
    }
}
