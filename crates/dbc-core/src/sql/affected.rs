//! "Preview affected rows" (task 11.21): the rows a simple `UPDATE` or `DELETE` would change, as
//! a `SELECT` over the same table with the statement's own `WHERE`, copied verbatim.

use super::SplitterRules;
use super::lexer::{Token, TokenKind, tokenize};

/// What a preview of a write is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AffectedPreview {
    /// `rows` selects the rows the write changes; `count` counts them.
    Select { rows: String, count: String },
    /// The statement is a write this cannot preview, and why.
    Refused(&'static str),
}

pub const REFUSED_CTE: &str = "A statement with a WITH clause can't be previewed";
pub const REFUSED_JOIN: &str = "A write that joins tables can't be previewed";
pub const REFUSED_USING: &str = "A write with USING can't be previewed";
pub const REFUSED_UPDATE_FROM: &str = "An UPDATE with FROM can't be previewed";
pub const REFUSED_ORDER_LIMIT: &str = "A write with ORDER BY or LIMIT can't be previewed";
pub const REFUSED_RETURNING: &str = "A write with RETURNING can't be previewed";
pub const REFUSED_TABLES: &str = "A write to more than one table can't be previewed";
pub const REFUSED_PLACEHOLDERS: &str = "A statement with placeholders can't be previewed";
pub const REFUSED_CURSOR: &str = "WHERE CURRENT OF can't be previewed";
pub const REFUSED_FORM: &str =
    "Only a plain UPDATE … SET … WHERE or DELETE FROM … WHERE can be previewed";

/// Modifiers MySQL allows between the verb and the table.
const MODIFIERS: [&str; 3] = ["LOW_PRIORITY", "IGNORE", "QUICK"];

/// The preview of `statement`, or `None` when it is not an `UPDATE` or `DELETE` at all.
///
/// Accepted: `UPDATE <table> [[AS] alias] SET … [WHERE …]` and
/// `DELETE FROM <table> [[AS] alias] [WHERE …]`. Everything else that writes is refused with a
/// reason: joins, `USING`, `FROM` in an `UPDATE`, a CTE, `ORDER BY`/`LIMIT`, `RETURNING`, more
/// than one table, `WHERE CURRENT OF`, and placeholders.
pub fn affected_preview(statement: &str, rules: SplitterRules) -> Option<AffectedPreview> {
    let tokens: Vec<Token> = tokenize(statement, rules)
        .into_iter()
        .filter(|t| !t.is_trivia() && t.kind != TokenKind::Semicolon)
        .collect();
    let words = Words {
        source: statement,
        tokens: &tokens,
    };
    let verb = words.keyword(0)?;
    match verb.as_str() {
        "UPDATE" | "DELETE" => {}
        "WITH" => return words.writes_at_depth_zero().then_some(refused(REFUSED_CTE)),
        _ => return None,
    }
    Some(preview(&words, verb == "UPDATE").unwrap_or_else(refused))
}

fn refused(reason: &'static str) -> AffectedPreview {
    AffectedPreview::Refused(reason)
}

fn preview(words: &Words<'_>, update: bool) -> Result<AffectedPreview, &'static str> {
    if words.has_placeholder() {
        return Err(REFUSED_PLACEHOLDERS);
    }
    let mut at = 1;
    while words
        .keyword(at)
        .is_some_and(|w| MODIFIERS.contains(&w.as_str()))
    {
        at += 1;
    }
    if !update {
        if words.keyword(at).as_deref() != Some("FROM") {
            // MySQL's `DELETE t1, t2 FROM …` names the tables first.
            return Err(REFUSED_TABLES);
        }
        at += 1;
    }
    let table_start = at;
    let after_table = words.table_end(at).ok_or(REFUSED_FORM)?;
    let after_alias = words.alias_end(after_table);
    let target = words.slice(table_start, after_alias);
    let mut at = after_alias;
    if update {
        expect_set(words, at)?;
        at = words
            .depth_zero_from(at, &["WHERE"])
            .unwrap_or(words.tokens.len());
        let set_clause = ["FROM", "ORDER", "LIMIT", "RETURNING"];
        if let Some(found) = words.first_depth_zero(after_alias, at, &set_clause) {
            return Err(clause_reason(&found));
        }
    }
    let condition = where_clause(words, at)?;
    let suffix = condition.map(|text| format!(" {text}")).unwrap_or_default();
    Ok(AffectedPreview::Select {
        rows: format!("SELECT * FROM {target}{suffix}"),
        count: format!("SELECT COUNT(*) FROM {target}{suffix}"),
    })
}

/// After the table: `SET` for an `UPDATE`; anything else names why not.
fn expect_set(words: &Words<'_>, at: usize) -> Result<(), &'static str> {
    match words.keyword(at).as_deref() {
        Some("SET") => Ok(()),
        _ => Err(after_table_reason(words, at)),
    }
}

/// From `at`, the statement's `WHERE …` to the end, or nothing; anything else is refused.
fn where_clause<'a>(words: &Words<'a>, at: usize) -> Result<Option<&'a str>, &'static str> {
    if at >= words.tokens.len() {
        return Ok(None);
    }
    if words.keyword(at).as_deref() != Some("WHERE") {
        return Err(after_table_reason(words, at));
    }
    if words.keyword(at + 1).as_deref() == Some("CURRENT")
        && words.keyword(at + 2).as_deref() == Some("OF")
    {
        return Err(REFUSED_CURSOR);
    }
    let end = words.tokens.len();
    if let Some(found) = words.first_depth_zero(at, end, &["ORDER", "LIMIT", "RETURNING"]) {
        return Err(clause_reason(&found));
    }
    Ok(Some(words.slice(at, end)))
}

fn after_table_reason(words: &Words<'_>, at: usize) -> &'static str {
    if words.text(at) == Some(",") {
        return REFUSED_TABLES;
    }
    match words.keyword(at).as_deref() {
        Some(
            "JOIN" | "INNER" | "LEFT" | "RIGHT" | "CROSS" | "NATURAL" | "FULL" | "STRAIGHT_JOIN",
        ) => REFUSED_JOIN,
        Some("USING") => REFUSED_USING,
        Some(other) => clause_reason(other),
        None => REFUSED_FORM,
    }
}

fn clause_reason(keyword: &str) -> &'static str {
    match keyword {
        "ORDER" | "LIMIT" => REFUSED_ORDER_LIMIT,
        "RETURNING" => REFUSED_RETURNING,
        "FROM" => REFUSED_UPDATE_FROM,
        _ => REFUSED_FORM,
    }
}

/// The statement's code tokens, with the source they index.
struct Words<'a> {
    source: &'a str,
    tokens: &'a [Token],
}

impl<'a> Words<'a> {
    fn text(&self, at: usize) -> Option<&'a str> {
        self.tokens.get(at).map(|t| t.text(self.source))
    }

    /// The token at `at` upper-cased, when it is a bare word.
    fn keyword(&self, at: usize) -> Option<String> {
        let token = self.tokens.get(at)?;
        (token.kind == TokenKind::Word).then(|| token.text(self.source).to_ascii_uppercase())
    }

    fn is_name(&self, at: usize) -> bool {
        self.tokens
            .get(at)
            .is_some_and(|t| matches!(t.kind, TokenKind::Word | TokenKind::QuotedIdent))
    }

    /// Source text from token `from` to the end of token `to - 1`, comments included.
    fn slice(&self, from: usize, to: usize) -> &'a str {
        match (
            self.tokens.get(from),
            to.checked_sub(1).and_then(|i| self.tokens.get(i)),
        ) {
            (Some(first), Some(last)) if last.end >= first.start => {
                &self.source[first.start..last.end]
            }
            _ => "",
        }
    }

    /// The end of a possibly qualified table name starting at `at` (`a`, `a.b`, `"a"."b"`).
    fn table_end(&self, at: usize) -> Option<usize> {
        if !self.is_name(at) || self.is_reserved(at) {
            return None;
        }
        let mut end = at + 1;
        while self.text(end) == Some(".") && self.is_name(end + 1) {
            end += 2;
        }
        Some(end)
    }

    /// After an optional `[AS] alias`.
    fn alias_end(&self, at: usize) -> usize {
        if self.keyword(at).as_deref() == Some("AS") && self.is_name(at + 1) {
            return at + 2;
        }
        if self.is_name(at) && !self.is_reserved(at) {
            return at + 1;
        }
        at
    }

    fn is_reserved(&self, at: usize) -> bool {
        self.keyword(at).is_some_and(|w| {
            matches!(
                w.as_str(),
                "SET"
                    | "WHERE"
                    | "FROM"
                    | "USING"
                    | "JOIN"
                    | "INNER"
                    | "LEFT"
                    | "RIGHT"
                    | "CROSS"
                    | "NATURAL"
                    | "FULL"
                    | "STRAIGHT_JOIN"
                    | "ORDER"
                    | "LIMIT"
                    | "RETURNING"
                    | "ONLY"
                    | "AS"
            )
        })
    }

    /// The first of `keywords` at parenthesis depth zero in `from..to`.
    fn first_depth_zero(&self, from: usize, to: usize, keywords: &[&str]) -> Option<String> {
        self.depth_zero_from(from, keywords)
            .filter(|&at| at < to)
            .and_then(|at| self.keyword(at))
    }

    fn is_one_of(&self, at: usize, keywords: &[&str]) -> bool {
        self.keyword(at)
            .is_some_and(|w| keywords.contains(&w.as_str()))
    }

    /// The index of the first of `keywords` at depth zero from `from`.
    fn depth_zero_from(&self, from: usize, keywords: &[&str]) -> Option<usize> {
        let mut depth = 0usize;
        for at in from..self.tokens.len() {
            match self.tokens[at].kind {
                TokenKind::OpenParen => depth += 1,
                TokenKind::CloseParen => depth = depth.saturating_sub(1),
                TokenKind::Word if depth == 0 && self.is_one_of(at, keywords) => return Some(at),
                _ => {}
            }
        }
        None
    }

    /// A `WITH` statement whose main statement is an `UPDATE` or `DELETE`.
    fn writes_at_depth_zero(&self) -> bool {
        self.depth_zero_from(1, &["UPDATE", "DELETE"]).is_some()
    }

    /// `?`, `$1` or `:name`, outside strings and comments.
    fn has_placeholder(&self) -> bool {
        (0..self.tokens.len()).any(|at| match self.text(at) {
            Some("?") => true,
            Some("$") => self.adjacent_word(at, |w| w.starts_with(|c: char| c.is_ascii_digit())),
            Some(":") => {
                let after_colon =
                    at > 0 && self.text(at - 1) == Some(":") && self.touching(at - 1, at);
                !after_colon && self.adjacent_word(at, |_| true)
            }
            _ => false,
        })
    }

    /// The token after `at` is a word written right after it, and passes `test`.
    fn adjacent_word(&self, at: usize, test: impl Fn(&str) -> bool) -> bool {
        self.touching(at, at + 1)
            && self.tokens[at + 1].kind == TokenKind::Word
            && test(self.tokens[at + 1].text(self.source))
    }

    fn touching(&self, left: usize, right: usize) -> bool {
        match (self.tokens.get(left), self.tokens.get(right)) {
            (Some(l), Some(r)) => l.end == r.start,
            _ => false,
        }
    }
}

#[cfg(test)]
#[path = "affected_tests.rs"]
mod tests;
