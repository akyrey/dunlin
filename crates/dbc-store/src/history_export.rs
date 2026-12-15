//! History as a `.sql` file (task 11.17): each statement after a comment with when it ran,
//! how long it took and how it ended, oldest first. Statements are written as recorded.

use crate::{HistoryEntry, HistoryOutcome};

const MS_PER_MINUTE: i64 = 60_000;
const MINUTES_PER_DAY: i64 = 24 * 60;

/// `2026-12-15 10:42:03` for `epoch_ms`, shifted by `utc_offset_minutes` (east positive).
pub fn format_timestamp(epoch_ms: i64, utc_offset_minutes: i32) -> String {
    let local_ms = epoch_ms + i64::from(utc_offset_minutes) * MS_PER_MINUTE;
    let minutes = local_ms.div_euclid(MS_PER_MINUTE);
    let seconds = local_ms.rem_euclid(MS_PER_MINUTE) / 1000;
    let days = minutes.div_euclid(MINUTES_PER_DAY);
    let minute_of_day = minutes.rem_euclid(MINUTES_PER_DAY);
    let (year, month, day) = civil_from_days(days);
    format!(
        "{year:04}-{month:02}-{day:02} {:02}:{:02}:{seconds:02}",
        minute_of_day / 60,
        minute_of_day % 60
    )
}

/// Days since 1970-01-01 to a proleptic Gregorian date (Howard Hinnant's algorithm).
fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let day_of_era = z.rem_euclid(146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted_month = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * shifted_month + 2) / 5 + 1;
    let month = if shifted_month < 10 {
        shifted_month + 3
    } else {
        shifted_month - 9
    };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

fn outcome(entry: &HistoryEntry) -> &'static str {
    match entry.outcome {
        HistoryOutcome::Rows | HistoryOutcome::Affected => "ok",
        HistoryOutcome::Error => "error",
    }
}

/// The statement ending in `;`. A last line with a `--` comment gets the `;` on its own line,
/// where the comment cannot swallow it.
fn terminated(statement: &str) -> String {
    let trimmed = statement.trim_end();
    if trimmed.ends_with(';') {
        return trimmed.to_owned();
    }
    let last_line = trimmed.rsplit('\n').next().unwrap_or(trimmed);
    if last_line.contains("--") {
        format!("{trimmed}\n;")
    } else {
        format!("{trimmed};")
    }
}

/// The file's text for `entries`, which are already oldest first.
pub fn history_sql(entries: &[HistoryEntry], utc_offset_minutes: i32) -> String {
    entries
        .iter()
        .map(|entry| {
            format!(
                "-- {} · {} ms · {}\n{}\n",
                format_timestamp(entry.started_at, utc_offset_minutes),
                entry.duration_ms,
                outcome(entry),
                terminated(&entry.statement)
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(statement: &str, outcome: HistoryOutcome) -> HistoryEntry {
        HistoryEntry {
            id: 1,
            connection_id: "c".into(),
            statement: statement.into(),
            // 2026-12-15 10:42:03.500 UTC
            started_at: 1_797_331_323_500,
            duration_ms: 120,
            outcome,
            row_count: None,
            truncated: false,
            error: None,
        }
    }

    #[test]
    fn formats_civil_time_with_the_offset() {
        assert_eq!(format_timestamp(0, 0), "1970-01-01 00:00:00");
        assert_eq!(
            format_timestamp(1_797_331_323_500, 0),
            "2026-12-15 10:42:03"
        );
        assert_eq!(
            format_timestamp(1_797_331_323_500, 60),
            "2026-12-15 11:42:03"
        );
        assert_eq!(
            format_timestamp(1_797_331_323_500, -11 * 60),
            "2026-12-14 23:42:03"
        );
        // A leap day, and a time before 1970.
        assert_eq!(format_timestamp(951_782_400_000, 0), "2000-02-29 00:00:00");
        assert_eq!(format_timestamp(-1_000, 0), "1969-12-31 23:59:59");
    }

    #[test]
    fn writes_each_statement_after_its_comment_ending_in_a_semicolon() {
        let entries = [
            entry("SELECT 1", HistoryOutcome::Rows),
            entry("DELETE FROM t;  ", HistoryOutcome::Affected),
            entry("SELECT * FRM t", HistoryOutcome::Error),
            entry("SELECT 1 -- note", HistoryOutcome::Rows),
        ];

        assert_eq!(
            history_sql(&entries, 0),
            "-- 2026-12-15 10:42:03 · 120 ms · ok\nSELECT 1;\n\n\
             -- 2026-12-15 10:42:03 · 120 ms · ok\nDELETE FROM t;\n\n\
             -- 2026-12-15 10:42:03 · 120 ms · error\nSELECT * FRM t;\n\n\
             -- 2026-12-15 10:42:03 · 120 ms · ok\nSELECT 1 -- note\n;\n"
        );
        assert_eq!(history_sql(&[], 0), "");
    }
}
