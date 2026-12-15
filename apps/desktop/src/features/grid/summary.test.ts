import type { Value } from "../../ipc";
import { MAX_SUMMARY_CELLS, type SelectionSummary, describeSummary, summarize } from "./summary";

const fail = (): SelectionSummary => {
  throw new Error("expected a summary");
};

const int = (v: string): Value => ({ t: "int", v });
const column = (values: Value[]) => values.map((v) => [v]);
const all = (rows: Value[][]) => ({
  top: 0,
  bottom: rows.length - 1,
  left: 0,
  right: (rows[0]?.length ?? 1) - 1,
});

describe("selection summary", () => {
  it("adds integers past 2^53 exactly", () => {
    const rows = column([int("9007199254740993"), int("1"), int("2")]);
    const summary = summarize(rows, all(rows));
    expect(summary?.numbers).toEqual({
      sum: "9007199254740996",
      average: "3002399751580332",
      min: "1",
      max: "9007199254740993",
      approximate: false,
    });
  });

  it("marks sums with decimals or floats as approximate", () => {
    const rows = column([{ t: "decimal", v: "0.1" }, { t: "float", v: "0.2" }, int("1")]);
    const summary = summarize(rows, all(rows));
    expect(summary?.numbers).toMatchObject({ sum: "1.3", approximate: true, min: "0.1", max: "1" });
    expect(describeSummary(summary ?? fail())).toContain("Sum ≈1.3");
  });

  it("averages integers that do not divide evenly", () => {
    const rows = column([int("1"), int("2")]);
    expect(summarize(rows, all(rows))?.numbers?.average).toBe("1.5");
  });

  it("counts nulls apart and skips them in the figures", () => {
    const rows = column([int("4"), { t: "null" }, int("6")]);
    const summary = summarize(rows, all(rows));
    expect(summary).toMatchObject({ count: 2, nulls: 1 });
    expect(describeSummary(summary ?? fail())).toBe(
      "2 values, 1 null · Sum 10 · Avg 5 · Min 4 · Max 6",
    );
  });

  it("shows only the count when any value is not a number", () => {
    const rows = [[int("1"), { t: "text", v: "Ada" } as Value]];
    const summary = summarize(rows, all(rows));
    expect(summary?.numbers).toBeNull();
    expect(describeSummary(summary ?? fail())).toBe("2 values");
  });

  it("says nothing for one cell or no selection", () => {
    const rows = column([int("1")]);
    expect(summarize(rows, all(rows))).toBeNull();
    expect(summarize(rows, null)).toBeNull();
  });

  it("only counts a selection above the cap", () => {
    const range = { top: 0, bottom: MAX_SUMMARY_CELLS, left: 0, right: 0 };
    const summary = summarize([], range);
    expect(summary).toMatchObject({ capped: true, count: MAX_SUMMARY_CELLS + 1, numbers: null });
    expect(describeSummary(summary ?? fail())).toBe("100,001 cells");
  });
});
