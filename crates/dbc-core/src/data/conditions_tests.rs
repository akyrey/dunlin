#![allow(clippy::unwrap_used)]

use rstest::rstest;

use super::*;
use crate::dialect::quote_with;
use crate::schema::{Column, NamespaceRef, ObjectKind, TableRef};
use crate::sql::SplitterRules;

struct Pg;

impl Dialect for Pg {
    fn quote_identifier(&self, name: &str) -> String {
        quote_with(name, '"')
    }
    fn splitter_rules(&self) -> SplitterRules {
        SplitterRules::default()
    }
    fn placeholder(&self, index: usize, type_name: &str) -> String {
        if type_name.is_empty() {
            format!("${index}")
        } else {
            format!("${index}::text::{type_name}")
        }
    }
}

fn column(name: &str, type_name: &str, category: TypeCategory) -> Column {
    Column {
        name: name.into(),
        type_name: type_name.into(),
        category,
        nullable: true,
        default: None,
        comment: None,
        ordinal: 1,
        generated: false,
    }
}

fn info() -> TableInfo {
    TableInfo {
        table: TableRef {
            namespace: NamespaceRef {
                catalog: None,
                schema: None,
            },
            name: "users".into(),
        },
        kind: ObjectKind::Table,
        comment: None,
        columns: vec![
            column("id", "integer", TypeCategory::Integer),
            column("na\"me", "text", TypeCategory::Text),
        ],
        primary_key: None,
        indexes: Vec::new(),
        foreign_keys: Vec::new(),
        unique_constraints: Vec::new(),
        check_constraints: Vec::new(),
        row_key: None,
        row_id: None,
    }
}

fn build(
    column: &str,
    op: ConditionOp,
    value: Option<Value>,
) -> Result<(String, Vec<Value>), DbError> {
    let mut params = Vec::new();
    let condition = ColumnCondition {
        column: column.into(),
        op,
        value,
    };
    condition_sql(&Pg, &info(), &condition, &mut params).map(|sql| (sql, params))
}

fn text(s: &str) -> Option<Value> {
    Some(Value::Text(s.into()))
}

#[rstest]
#[case(ConditionOp::Eq, "\"id\" = $1::text::integer")]
#[case(ConditionOp::NotEq, "\"id\" <> $1::text::integer")]
fn compares_with_a_bound_value_of_the_column_type(#[case] op: ConditionOp, #[case] sql: &str) {
    let (built, params) = build("id", op, Some(Value::Int(7))).unwrap();
    assert_eq!(built, sql);
    assert_eq!(params, vec![Value::Int(7)]);
}

#[rstest]
#[case(ConditionOp::Contains, "%50!% off!_now!!%")]
#[case(ConditionOp::StartsWith, "50!% off!_now!!%")]
#[case(ConditionOp::EndsWith, "%50!% off!_now!!")]
fn patterns_escape_wildcards_and_bind_the_value(#[case] op: ConditionOp, #[case] bound: &str) {
    let (built, params) = build("na\"me", op, text("50% off_now!")).unwrap();
    assert_eq!(built, "\"na\"\"me\" LIKE $1::text::text ESCAPE '!'");
    assert_eq!(params, vec![Value::Text(bound.into())]);
}

#[test]
fn null_tests_take_no_value() {
    assert_eq!(
        build("id", ConditionOp::IsNull, None).unwrap().0,
        "\"id\" IS NULL"
    );
    let (sql, params) = build("id", ConditionOp::IsNotNull, Some(Value::Int(1))).unwrap();
    assert_eq!(sql, "\"id\" IS NOT NULL");
    assert!(params.is_empty());
}

#[test]
fn equality_with_null_is_a_null_test() {
    assert_eq!(
        build("id", ConditionOp::Eq, Some(Value::Null)).unwrap().0,
        "\"id\" IS NULL"
    );
    assert_eq!(
        build("id", ConditionOp::NotEq, Some(Value::Null))
            .unwrap()
            .0,
        "\"id\" IS NOT NULL"
    );
}

#[test]
fn refuses_what_it_cannot_build() {
    assert_eq!(
        build("missing", ConditionOp::Eq, Some(Value::Int(1)))
            .unwrap_err()
            .code,
        crate::error::DbErrorCode::NotFound
    );
    assert!(build("id", ConditionOp::Eq, None).is_err());
    assert!(build("id", ConditionOp::Contains, text("1")).is_err());
    assert!(build("na\"me", ConditionOp::Contains, Some(Value::Int(1))).is_err());
    assert!(build("na\"me", ConditionOp::StartsWith, Some(Value::Null)).is_err());
}

#[test]
fn escape_like_leaves_other_characters() {
    assert_eq!(escape_like("a'b\\c"), "a'b\\c");
    assert_eq!(escape_like("%_!"), "!%!_!!");
}
