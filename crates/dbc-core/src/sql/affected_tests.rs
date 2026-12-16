use rstest::rstest;

use super::*;

fn postgres() -> SplitterRules {
    SplitterRules {
        dollar_quoting: true,
        nested_block_comments: true,
        ..SplitterRules::default()
    }
}

fn mysql() -> SplitterRules {
    SplitterRules {
        backtick_identifiers: true,
        hash_comments: true,
        backslash_escapes: true,
        delimiter_command: true,
        ..SplitterRules::default()
    }
}

fn rows(sql: &str, rules: SplitterRules) -> (String, String) {
    match affected_preview(sql, rules) {
        Some(AffectedPreview::Select { rows, count }) => (rows, count),
        other => panic!("expected a preview of {sql:?}, got {other:?}"),
    }
}

#[rstest]
#[case::update("UPDATE t SET a = 1 WHERE id = 3", "SELECT * FROM t WHERE id = 3")]
#[case::update_all("UPDATE t SET a = 1", "SELECT * FROM t")]
#[case::delete("DELETE FROM t WHERE a > 2", "SELECT * FROM t WHERE a > 2")]
#[case::delete_all("delete from t", "SELECT * FROM t")]
#[case::qualified(
    "UPDATE \"sales\".\"order\" SET a = 1 WHERE b IS NULL",
    "SELECT * FROM \"sales\".\"order\" WHERE b IS NULL"
)]
#[case::alias(
    "UPDATE t AS x SET a = 1 WHERE x.id = 1",
    "SELECT * FROM t AS x WHERE x.id = 1"
)]
#[case::bare_alias("DELETE FROM t x WHERE x.id = 1", "SELECT * FROM t x WHERE x.id = 1")]
#[case::subquery_in_where(
    "DELETE FROM t WHERE id IN (SELECT id FROM u ORDER BY id LIMIT 3)",
    "SELECT * FROM t WHERE id IN (SELECT id FROM u ORDER BY id LIMIT 3)"
)]
#[case::subquery_in_set(
    "UPDATE t SET a = (SELECT max(b) FROM u) WHERE id = 1",
    "SELECT * FROM t WHERE id = 1"
)]
#[case::where_keyword_in_string(
    "UPDATE t SET note = 'WHERE x' WHERE id = 2",
    "SELECT * FROM t WHERE id = 2"
)]
#[case::trailing_comment_dropped(
    "UPDATE t SET a = 1 -- set\nWHERE id = 1 /* one */",
    "SELECT * FROM t WHERE id = 1"
)]
#[case::trailing_semicolon("DELETE FROM t WHERE id = 1;", "SELECT * FROM t WHERE id = 1")]
#[case::cast_is_not_a_placeholder(
    "DELETE FROM t WHERE created < '2026-01-01'::date",
    "SELECT * FROM t WHERE created < '2026-01-01'::date"
)]
fn accepted_forms_select_the_same_rows(#[case] sql: &str, #[case] expected: &str) {
    let (select, count) = rows(sql, postgres());
    assert_eq!(select, expected);
    assert_eq!(count, expected.replacen("SELECT *", "SELECT COUNT(*)", 1));
}

#[rstest]
#[case::mysql_modifiers(
    "UPDATE LOW_PRIORITY IGNORE `t` SET a = 1 WHERE id = 1",
    "SELECT * FROM `t` WHERE id = 1"
)]
#[case::mysql_delete_quick(
    "DELETE QUICK FROM t WHERE a = 'it\\'s'",
    "SELECT * FROM t WHERE a = 'it\\'s'"
)]
fn mysql_forms_are_accepted(#[case] sql: &str, #[case] expected: &str) {
    assert_eq!(rows(sql, mysql()).0, expected);
}

#[rstest]
#[case::cte(
    "WITH x AS (SELECT 1) DELETE FROM t WHERE id IN (SELECT * FROM x)",
    REFUSED_CTE
)]
#[case::join("UPDATE t JOIN u ON u.id = t.id SET t.a = 1", REFUSED_JOIN)]
#[case::left_join("DELETE FROM t LEFT JOIN u ON u.id = t.id", REFUSED_JOIN)]
#[case::using("DELETE FROM t USING u WHERE t.id = u.id", REFUSED_USING)]
#[case::update_from("UPDATE t SET a = u.a FROM u WHERE t.id = u.id", REFUSED_UPDATE_FROM)]
#[case::order_limit(
    "UPDATE t SET a = 1 WHERE b = 2 ORDER BY id LIMIT 5",
    REFUSED_ORDER_LIMIT
)]
#[case::limit_without_where("UPDATE t SET a = 1 LIMIT 5", REFUSED_ORDER_LIMIT)]
#[case::delete_limit("DELETE FROM t LIMIT 5", REFUSED_ORDER_LIMIT)]
#[case::returning("DELETE FROM t WHERE id = 1 RETURNING *", REFUSED_RETURNING)]
#[case::returning_without_where("UPDATE t SET a = 1 RETURNING a", REFUSED_RETURNING)]
#[case::two_tables("UPDATE t, u SET t.a = u.a WHERE t.id = u.id", REFUSED_TABLES)]
#[case::mysql_multi_delete("DELETE t, u FROM t JOIN u ON t.id = u.id", REFUSED_TABLES)]
#[case::question_mark("DELETE FROM t WHERE id = ?", REFUSED_PLACEHOLDERS)]
#[case::dollar("UPDATE t SET a = $1 WHERE id = $2", REFUSED_PLACEHOLDERS)]
#[case::named("DELETE FROM t WHERE id = :id", REFUSED_PLACEHOLDERS)]
#[case::cursor("DELETE FROM t WHERE CURRENT OF c", REFUSED_CURSOR)]
#[case::only("UPDATE ONLY t SET a = 1", REFUSED_FORM)]
#[case::no_set("UPDATE t", REFUSED_FORM)]
fn other_writes_are_refused_with_a_reason(#[case] sql: &str, #[case] reason: &'static str) {
    assert_eq!(
        affected_preview(sql, postgres()),
        Some(AffectedPreview::Refused(reason))
    );
}

#[rstest]
#[case::select("SELECT * FROM t")]
#[case::insert("INSERT INTO t VALUES (1)")]
#[case::cte_select("WITH x AS (SELECT 1) SELECT * FROM x")]
#[case::ddl("DROP TABLE t")]
#[case::empty("")]
fn statements_that_are_not_updates_or_deletes_have_no_preview(#[case] sql: &str) {
    assert_eq!(affected_preview(sql, postgres()), None);
}
