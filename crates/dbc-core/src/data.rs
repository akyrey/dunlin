//! Table browsing (Phase 6): one page of a table, row counts, one full cell value.
//!
//! The statements are built here from the dialect, the table's description and the request, so
//! every driver shares them (D-022). Identifiers are quoted by the dialect; key values are bound
//! parameters. The filter is the user's own `WHERE` expression, like SQL typed in the editor:
//! it is checked to be a single statement and wrapped in parentheses, never edited.

use serde::{Deserialize, Serialize};

use crate::dialect::Dialect;
use crate::driver::Connection;
use crate::error::{DbError, DbErrorCode};
use crate::result::{ExecuteOptions, ResultSet, StatementOutcome};
use crate::schema::{TableInfo, TableRef};
use crate::sql;
use crate::value::Value;

mod conditions;

pub use conditions::{ColumnCondition, ConditionOp, condition_sql, escape_like};

/// Rows per page unless the request says otherwise.
pub const DEFAULT_PAGE_SIZE: usize = 200;
/// Upper bound for one page.
pub const MAX_PAGE_SIZE: usize = 10_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct SortKey {
    pub column: String,
    pub descending: bool,
}

/// `column = value`, bound as a parameter (foreign key navigation, cell lookups).
#[derive(Debug, Clone, PartialEq)]
pub struct KeyValue {
    pub column: String,
    pub value: Value,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TablePageRequest {
    pub table: TableRef,
    /// A raw `WHERE` expression typed by the user.
    pub filter: Option<String>,
    /// Equality conditions on columns, combined with the filter.
    pub key: Vec<KeyValue>,
    /// "Filter by this value" conditions, combined with the filter and the key (task 11.8).
    pub conditions: Vec<ColumnCondition>,
    /// Empty: row key order, when the table has one.
    pub sort: Vec<SortKey>,
    pub limit: usize,
    pub offset: u64,
    /// Keyset pagination: the order values of the row before the page, from [`cursor`]. The
    /// page then starts after that row and `offset` is ignored. Empty: start at `offset`.
    pub after: Vec<Value>,
}

/// Counts cross IPC as strings, like every 64-bit number (D-003).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "kind", content = "rows", rename_all = "snake_case")]
pub enum RowCount {
    Exact(
        #[serde(with = "as_string")]
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        u64,
    ),
    Estimate(
        #[serde(with = "as_string")]
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        u64,
    ),
    Unknown,
}

mod as_string {
    use serde::{Deserialize, Deserializer, Serializer};

    pub(super) fn serialize<S: Serializer>(value: &u64, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(value)
    }

    pub(super) fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<u64, D::Error> {
        String::deserialize(deserializer)?
            .parse()
            .map_err(serde::de::Error::custom)
    }
}

/// A statement and the values for its placeholders, in order.
#[derive(Debug, Clone, PartialEq)]
pub struct BoundSql {
    pub sql: String,
    pub params: Vec<Value>,
}

fn invalid(code: DbErrorCode, message: impl Into<String>) -> DbError {
    DbError::new(code, message)
}

fn column_type(info: &TableInfo, column: &str) -> Result<String, DbError> {
    info.column_named(column)
        .map(|c| c.type_name)
        .ok_or_else(|| {
            invalid(
                DbErrorCode::NotFound,
                format!("{} has no column {column}", info.table.name),
            )
        })
}

/// What limits the rows of a page or a count: the user's filter, key values and conditions.
#[derive(Debug, Clone, Copy, Default)]
pub struct RowFilter<'a> {
    pub filter: Option<&'a str>,
    pub key: &'a [KeyValue],
    pub conditions: &'a [ColumnCondition],
}

impl<'a> RowFilter<'a> {
    pub fn of(request: &'a TablePageRequest) -> Self {
        Self {
            filter: request.filter.as_deref(),
            key: &request.key,
            conditions: &request.conditions,
        }
    }

    fn is_empty(&self) -> bool {
        self.filter.is_none_or(|f| f.trim().is_empty())
            && self.key.is_empty()
            && self.conditions.is_empty()
    }
}

/// `WHERE (<filter>) AND "a" = $1 ...`, or nothing.
fn where_clause<D: Dialect + ?Sized>(
    dialect: &D,
    info: &TableInfo,
    rows: RowFilter<'_>,
    params: &mut Vec<Value>,
) -> Result<String, DbError> {
    let RowFilter {
        filter,
        key,
        conditions: column_conditions,
    } = rows;
    let mut conditions = Vec::new();
    if let Some(filter) = filter.map(str::trim).filter(|f| !f.is_empty()) {
        let statements = sql::split(filter, dialect.splitter_rules());
        if statements.len() > 1 || filter.trim_end().ends_with(';') {
            return Err(invalid(
                DbErrorCode::Syntax,
                "The filter must be one expression, without ';'",
            ));
        }
        conditions.push(format!("({filter})"));
    }
    for KeyValue { column, value } in key {
        let type_name = column_type(info, column)?;
        let quoted = dialect.quote_identifier(column);
        if *value == Value::Null {
            conditions.push(format!("{quoted} IS NULL"));
            continue;
        }
        params.push(value.clone());
        conditions.push(format!(
            "{quoted} = {}",
            dialect.placeholder(params.len(), &type_name)
        ));
    }
    for condition in column_conditions {
        conditions.push(condition_sql(dialect, info, condition, params)?);
    }
    Ok(if conditions.is_empty() {
        String::new()
    } else {
        format!(" WHERE {}", conditions.join(" AND "))
    })
}

/// `SELECT * FROM <table> [WHERE ...] [ORDER BY ...] LIMIT n OFFSET m`. Sort columns must be
/// columns of the table; without a sort, rows come in row key order when there is one.
pub fn page_sql<D: Dialect + ?Sized>(
    dialect: &D,
    info: &TableInfo,
    request: &TablePageRequest,
) -> Result<BoundSql, DbError> {
    let mut bound = select_sql(dialect, info, request, None)?;
    // Rows addressed by an implicit row id need it in the page: `SELECT "rowid", * ...`.
    if info.uses_row_id()
        && let Some(id) = &info.row_id
    {
        bound.sql = bound.sql.replacen(
            "SELECT *",
            &format!("SELECT {}, *", dialect.quote_identifier(id)),
            1,
        );
    }
    let limit = request.limit.clamp(1, MAX_PAGE_SIZE);
    bound.sql.push_str(&format!(" LIMIT {limit}"));
    if request.after.is_empty() {
        bound.sql.push_str(&format!(" OFFSET {}", request.offset));
    }
    Ok(bound)
}

/// The whole order of a page: the sort, then the row key columns it leaves out, so rows with
/// equal sort values still come in a fixed order.
pub fn page_order(info: &TableInfo, sort: &[SortKey]) -> Vec<SortKey> {
    let row_key = info.row_key.as_deref().unwrap_or_default();
    let tiebreak = row_key
        .iter()
        .filter(|column| !sort.iter().any(|key| &key.column == *column))
        .map(|column| SortKey {
            column: column.clone(),
            descending: false,
        });
    sort.iter().cloned().chain(tiebreak).collect()
}

/// The page order when pages can seek instead of skipping rows: the table has a row key (so the
/// order is total) and no order column can be `NULL` (whose place in the order differs between
/// databases). `None`: pages use `OFFSET`.
pub fn keyset_order(info: &TableInfo, sort: &[SortKey]) -> Option<Vec<SortKey>> {
    if info.row_key.as_deref().is_none_or(<[String]>::is_empty) {
        return None;
    }
    let order = page_order(info, sort);
    order
        .iter()
        .all(|key| info.column_named(&key.column).is_some_and(|c| !c.nullable))
        .then_some(order)
}

/// Where the page after row `index` of `page` starts: that row's values of the keyset order.
/// `None` when the order cannot seek or a column is missing from the page.
pub fn cursor(
    info: &TableInfo,
    sort: &[SortKey],
    page: &ResultSet,
    index: usize,
) -> Option<Vec<Value>> {
    let row = page.rows.get(index)?;
    keyset_order(info, sort)?
        .iter()
        .map(|key| {
            let position = page.columns.iter().position(|c| c.name == key.column)?;
            row.get(position).cloned()
        })
        .collect()
}

fn unseekable() -> DbError {
    invalid(
        DbErrorCode::Unsupported,
        "This page cannot continue from a row; reload it from the first page",
    )
}

/// `c1 >= ?  AND (c1 > ? OR (c1 = ? AND c2 > ?) ...)`: the rows after `after` in `order`. The
/// leading bound lets every database use an index on the first column; `<` replaces `>` for a
/// descending column. Each placeholder gets its own parameter, for positional dialects.
fn seek_condition<D: Dialect + ?Sized>(
    dialect: &D,
    info: &TableInfo,
    order: &[SortKey],
    after: &[Value],
    params: &mut Vec<Value>,
) -> Result<String, DbError> {
    if order.is_empty() || order.len() != after.len() || after.contains(&Value::Null) {
        return Err(unseekable());
    }
    let types = order
        .iter()
        .map(|key| column_type(info, &key.column))
        .collect::<Result<Vec<_>, _>>()?;
    // Placeholders are numbered in the order they appear in the text.
    let mut bind = |index: usize| {
        params.push(after[index].clone());
        dialect.placeholder(params.len(), &types[index])
    };
    let column = |index: usize| dialect.quote_identifier(&order[index].column);
    let past = |index: usize| if order[index].descending { "<" } else { ">" };
    let single = |index: usize, bind: &mut dyn FnMut(usize) -> String| {
        format!("{} {} {}", column(index), past(index), bind(index))
    };
    if order.len() == 1 {
        return Ok(single(0, &mut bind));
    }
    let lead = format!("{} {}= {}", column(0), past(0), bind(0));
    let mut branches = vec![single(0, &mut bind)];
    for i in 1..order.len() {
        let mut terms: Vec<String> = (0..i)
            .map(|j| format!("{} = {}", column(j), bind(j)))
            .collect();
        terms.push(single(i, &mut bind));
        branches.push(format!("({})", terms.join(" AND ")));
    }
    Ok(format!("{lead} AND ({})", branches.join(" OR ")))
}

/// The rows `request` selects (filter, key, sort), without `LIMIT`: a whole-table export
/// (task 8.3). `columns` lists the columns to select, `*` when `None`.
pub fn select_sql<D: Dialect + ?Sized>(
    dialect: &D,
    info: &TableInfo,
    request: &TablePageRequest,
    columns: Option<&[String]>,
) -> Result<BoundSql, DbError> {
    let mut params = Vec::new();
    let where_clause = where_clause(dialect, info, RowFilter::of(request), &mut params)?;
    let where_clause = if request.after.is_empty() {
        where_clause
    } else {
        let keyset = keyset_order(info, &request.sort).ok_or_else(unseekable)?;
        let seek = seek_condition(dialect, info, &keyset, &request.after, &mut params)?;
        if where_clause.is_empty() {
            format!(" WHERE {seek}")
        } else {
            format!("{where_clause} AND {seek}")
        }
    };
    let mut order = Vec::new();
    for key in page_order(info, &request.sort) {
        column_type(info, &key.column)?;
        let direction = if key.descending { " DESC" } else { "" };
        order.push(format!(
            "{}{direction}",
            dialect.quote_identifier(&key.column)
        ));
    }
    let order_by = if order.is_empty() {
        String::new()
    } else {
        format!(" ORDER BY {}", order.join(", "))
    };
    let list = match columns {
        Some(names) => {
            let quoted = names
                .iter()
                .map(|name| column_type(info, name).map(|_| dialect.quote_identifier(name)))
                .collect::<Result<Vec<_>, _>>()?;
            quoted.join(", ")
        }
        None => "*".to_owned(),
    };
    let sql = format!(
        "SELECT {list} FROM {}{where_clause}{order_by}",
        dialect.qualified_name(&request.table)
    );
    Ok(BoundSql { sql, params })
}

/// `SELECT count(*) FROM <table> [WHERE ...]`.
pub fn count_sql<D: Dialect + ?Sized>(
    dialect: &D,
    info: &TableInfo,
    rows: RowFilter<'_>,
) -> Result<BoundSql, DbError> {
    let mut params = Vec::new();
    let where_clause = where_clause(dialect, info, rows, &mut params)?;
    let sql = format!(
        "SELECT count(*) FROM {}{where_clause}",
        dialect.qualified_name(&info.table)
    );
    Ok(BoundSql { sql, params })
}

/// `SELECT <column> FROM <table> WHERE <row key> = ...`, for a value truncated on the wire.
pub fn cell_sql<D: Dialect + ?Sized>(
    dialect: &D,
    info: &TableInfo,
    key: &[KeyValue],
    column: &str,
) -> Result<BoundSql, DbError> {
    column_type(info, column)?;
    let row_key = info.row_key.as_deref().unwrap_or_default();
    let mut given: Vec<&str> = key.iter().map(|k| k.column.as_str()).collect();
    let mut wanted: Vec<&str> = row_key.iter().map(String::as_str).collect();
    given.sort_unstable();
    wanted.sort_unstable();
    if wanted.is_empty() || given != wanted {
        return Err(invalid(
            DbErrorCode::Unsupported,
            "The row cannot be addressed: the table has no primary key or unique not-null key",
        ));
    }
    let mut params = Vec::new();
    let rows = RowFilter {
        key,
        ..RowFilter::default()
    };
    let where_clause = where_clause(dialect, info, rows, &mut params)?;
    let sql = format!(
        "SELECT {} FROM {}{where_clause}",
        dialect.quote_identifier(column),
        dialect.qualified_name(&info.table)
    );
    Ok(BoundSql { sql, params })
}

fn rows(outcome: StatementOutcome) -> Result<ResultSet, DbError> {
    match outcome {
        StatementOutcome::Rows(result) => Ok(result),
        StatementOutcome::Affected { .. } => {
            Err(invalid(DbErrorCode::Internal, "The query returned no rows"))
        }
    }
}

/// One page of the table.
pub async fn fetch_page(
    connection: &dyn Connection,
    dialect: &dyn Dialect,
    info: &TableInfo,
    request: &TablePageRequest,
) -> Result<ResultSet, DbError> {
    let bound = page_sql(dialect, info, request)?;
    let options = ExecuteOptions {
        row_limit: request.limit.clamp(1, MAX_PAGE_SIZE),
    };
    rows(
        connection
            .query_params(&bound.sql, &bound.params, &options)
            .await?,
    )
}

/// An exact count when asked for, else the driver's estimate (only without a filter).
pub async fn count_rows(
    connection: &dyn Connection,
    dialect: &dyn Dialect,
    info: &TableInfo,
    limits: RowFilter<'_>,
    exact: bool,
) -> Result<RowCount, DbError> {
    if !exact {
        if !limits.is_empty() {
            return Ok(RowCount::Unknown);
        }
        return Ok(connection
            .estimate_rows(&info.table)
            .await?
            .map_or(RowCount::Unknown, RowCount::Estimate));
    }
    let bound = count_sql(dialect, info, limits)?;
    let result = rows(
        connection
            .query_params(&bound.sql, &bound.params, &ExecuteOptions { row_limit: 1 })
            .await?,
    )?;
    let count = match result.rows.first().and_then(|row| row.first()) {
        Some(Value::Int(n)) => u64::try_from(*n).ok(),
        Some(Value::UInt(n)) => Some(*n),
        Some(Value::Decimal(text) | Value::Text(text)) => text.parse().ok(),
        _ => None,
    };
    count
        .map(RowCount::Exact)
        .ok_or_else(|| invalid(DbErrorCode::Internal, "count(*) returned no number"))
}

/// The full value of one cell, addressed by the row key.
pub async fn fetch_cell(
    connection: &dyn Connection,
    dialect: &dyn Dialect,
    info: &TableInfo,
    key: &[KeyValue],
    column: &str,
) -> Result<Value, DbError> {
    let bound = cell_sql(dialect, info, key, column)?;
    let result = rows(
        connection
            .query_params(&bound.sql, &bound.params, &ExecuteOptions { row_limit: 1 })
            .await?,
    )?;
    result
        .rows
        .into_iter()
        .next()
        .and_then(|row| row.into_iter().next())
        .ok_or_else(|| invalid(DbErrorCode::NotFound, "The row no longer exists"))
}

#[cfg(test)]
mod tests;
