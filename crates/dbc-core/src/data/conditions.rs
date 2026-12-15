//! Column conditions on a table page: "filter by this value" (task 11.8).
//!
//! Each condition is SQL built here: the column through the dialect, the value as a bound
//! parameter, never concatenated. The `LIKE` forms escape the value's wildcards with `!`, which
//! every supported server accepts as an `ESCAPE` character without backslash rules.

use serde::{Deserialize, Serialize};

use crate::dialect::Dialect;
use crate::error::{DbError, DbErrorCode};
use crate::result::TypeCategory;
use crate::schema::TableInfo;
use crate::value::Value;

/// How a condition compares the column with its value.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum ConditionOp {
    Eq,
    NotEq,
    Contains,
    StartsWith,
    EndsWith,
    IsNull,
    IsNotNull,
}

impl ConditionOp {
    /// Whether the condition needs a value.
    pub fn takes_value(self) -> bool {
        !matches!(self, Self::IsNull | Self::IsNotNull)
    }

    fn is_pattern(self) -> bool {
        matches!(self, Self::Contains | Self::StartsWith | Self::EndsWith)
    }
}

/// `column <op> value`; `value` is `None` for the null tests.
#[derive(Debug, Clone, PartialEq)]
pub struct ColumnCondition {
    pub column: String,
    pub op: ConditionOp,
    pub value: Option<Value>,
}

/// The `LIKE` escape character.
const ESCAPE: char = '!';

/// `text` with `%`, `_` and the escape character matched literally.
pub fn escape_like(text: &str) -> String {
    let mut escaped = String::with_capacity(text.len());
    for c in text.chars() {
        if matches!(c, '%' | '_' | ESCAPE) {
            escaped.push(ESCAPE);
        }
        escaped.push(c);
    }
    escaped
}

fn invalid(message: impl Into<String>) -> DbError {
    DbError::new(DbErrorCode::Unsupported, message)
}

fn pattern(op: ConditionOp, value: &Value) -> Result<String, DbError> {
    let Value::Text(text) = value else {
        return Err(invalid("A text pattern needs a text value"));
    };
    let text = escape_like(text);
    Ok(match op {
        ConditionOp::Contains => format!("%{text}%"),
        ConditionOp::StartsWith => format!("{text}%"),
        _ => format!("%{text}"),
    })
}

/// One condition as SQL, its values appended to `params`.
pub fn condition_sql<D: Dialect + ?Sized>(
    dialect: &D,
    info: &TableInfo,
    condition: &ColumnCondition,
    params: &mut Vec<Value>,
) -> Result<String, DbError> {
    let column = info.column_named(&condition.column).ok_or_else(|| {
        DbError::new(
            DbErrorCode::NotFound,
            format!("{} has no column {}", info.table.name, condition.column),
        )
    })?;
    let quoted = dialect.quote_identifier(&column.name);
    let op = condition.op;
    let value = match (op.takes_value(), &condition.value) {
        (false, _) => None,
        (true, Some(value)) => Some(value),
        (true, None) => return Err(invalid(format!("The condition on {quoted} needs a value"))),
    };
    let Some(value) = value else {
        let test = if op == ConditionOp::IsNull {
            "IS NULL"
        } else {
            "IS NOT NULL"
        };
        return Ok(format!("{quoted} {test}"));
    };
    if *value == Value::Null {
        return Ok(match op {
            ConditionOp::Eq => format!("{quoted} IS NULL"),
            ConditionOp::NotEq => format!("{quoted} IS NOT NULL"),
            _ => return Err(invalid("A text pattern needs a text value")),
        });
    }
    if op.is_pattern() {
        if column.category != TypeCategory::Text {
            return Err(invalid(format!("{quoted} is not a text column")));
        }
        params.push(Value::Text(pattern(op, value)?));
        // A pattern is text whatever the column's own text type is called.
        let placeholder = dialect.placeholder(params.len(), "text");
        return Ok(format!("{quoted} LIKE {placeholder} ESCAPE '{ESCAPE}'"));
    }
    params.push(value.clone());
    let placeholder = dialect.placeholder(params.len(), &column.type_name);
    let comparison = if op == ConditionOp::Eq { "=" } else { "<>" };
    Ok(format!("{quoted} {comparison} {placeholder}"))
}

#[cfg(test)]
#[path = "conditions_tests.rs"]
mod tests;
