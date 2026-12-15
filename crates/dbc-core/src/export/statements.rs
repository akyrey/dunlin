//! Markdown tables and `UPDATE` statements (task 11.10), for copying rows elsewhere.

use crate::dialect::Dialect;
use crate::error::{DbError, DbErrorCode};
use crate::result::ColumnMeta;
use crate::schema::TableRef;
use crate::value::Value;

/// What a Markdown cell shows for `NULL`.
const MARKDOWN_NULL: &str = "NULL";

/// A Markdown table cell: pipes escaped, line breaks as `<br>`.
pub fn markdown_cell(text: &str) -> String {
    text.replace('\\', "\\\\")
        .replace('|', "\\|")
        .replace("\r\n", "<br>")
        .replace(['\n', '\r'], "<br>")
}

fn markdown_line(cells: impl Iterator<Item = String>) -> String {
    let cells: Vec<String> = cells.collect();
    format!("| {} |\n", cells.join(" | "))
}

/// The header and separator lines.
pub fn markdown_header(columns: &[ColumnMeta]) -> String {
    let names = markdown_line(columns.iter().map(|c| markdown_cell(&c.name)));
    let rule = markdown_line(columns.iter().map(|_| "---".to_owned()));
    format!("{names}{rule}")
}

/// One row; `text` gives a value's text, `None` for `NULL`.
pub fn markdown_row(row: &[Value], text: impl Fn(&Value) -> Option<String>) -> String {
    markdown_line(
        row.iter()
            .map(|v| text(v).map_or_else(|| MARKDOWN_NULL.to_owned(), |t| markdown_cell(&t))),
    )
}

fn invalid(message: impl Into<String>) -> DbError {
    DbError::new(DbErrorCode::Unsupported, message)
}

/// The positions of the key columns among `columns`; every key column must be there.
pub fn key_positions(columns: &[ColumnMeta], key: &[String]) -> Result<Vec<usize>, DbError> {
    if key.is_empty() {
        return Err(invalid("UPDATE statements need the table's row key"));
    }
    key.iter()
        .map(|name| {
            columns
                .iter()
                .position(|c| &c.name == name)
                .ok_or_else(|| invalid(format!("The rows do not include the key column {name}")))
        })
        .collect()
}

/// `UPDATE <table> SET <other columns> WHERE <key columns>;` for one row. Literals come from
/// the dialect, as for `INSERT`.
pub fn update_statement(
    dialect: &dyn Dialect,
    table: &TableRef,
    columns: &[ColumnMeta],
    keys: &[usize],
    row: &[Value],
) -> Result<String, DbError> {
    let literal = |index: usize| {
        let column = &columns[index];
        let value = row.get(index).unwrap_or(&Value::Null);
        (
            dialect.quote_identifier(&column.name),
            dialect.render_literal(value, &column.type_name),
            value,
        )
    };
    let set: Vec<String> = (0..columns.len())
        .filter(|i| !keys.contains(i))
        .map(|i| {
            let (name, value, _) = literal(i);
            format!("{name} = {value}")
        })
        .collect();
    if set.is_empty() {
        return Err(invalid(
            "Select a column besides the key to write UPDATE statements",
        ));
    }
    let condition: Vec<String> = keys
        .iter()
        .map(|&i| {
            let (name, value, raw) = literal(i);
            if *raw == Value::Null {
                format!("{name} IS NULL")
            } else {
                format!("{name} = {value}")
            }
        })
        .collect();
    Ok(format!(
        "UPDATE {} SET {} WHERE {};\n",
        dialect.qualified_name(table),
        set.join(", "),
        condition.join(" AND ")
    ))
}
