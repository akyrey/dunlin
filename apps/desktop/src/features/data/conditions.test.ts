import type { Value } from "../../ipc";
import { addCondition, choicesFor, conditionFor, describeCondition, opsFor } from "./conditions";

const text = (v: string, truncated?: boolean): Value => ({ t: "text", v, truncated });

describe("value conditions", () => {
  it("offers comparisons, patterns and null tests on a text cell", () => {
    expect(opsFor("text", text("Ada"))).toEqual([
      "eq",
      "not_eq",
      "contains",
      "starts_with",
      "ends_with",
      "is_null",
      "is_not_null",
    ]);
  });

  it("offers only prefix matches on a cut text value", () => {
    expect(opsFor("text", text("a long", true))).toEqual([
      "starts_with",
      "contains",
      "is_null",
      "is_not_null",
    ]);
  });

  it("offers comparisons without patterns on numbers and dates", () => {
    expect(opsFor("integer", { t: "int", v: "7" })).toEqual([
      "eq",
      "not_eq",
      "is_null",
      "is_not_null",
    ]);
    expect(opsFor("temporal", { t: "date", v: "2026-01-02" })).toContain("eq");
  });

  it("offers only null tests on NULL, binary and JSON cells", () => {
    expect(opsFor("integer", { t: "null" })).toEqual(["is_null", "is_not_null"]);
    expect(opsFor("binary", { t: "bytes", v: "AA==", len: 1 })).toEqual(["is_null", "is_not_null"]);
    expect(opsFor("json", { t: "json", v: "{}" })).toEqual(["is_null", "is_not_null"]);
  });

  it("sends patterns as plain text and null tests without a value", () => {
    expect(conditionFor("name", "starts_with", text("Ad", true))).toEqual({
      column: "name",
      op: "starts_with",
      value: { t: "text", v: "Ad" },
    });
    expect(conditionFor("id", "is_null", { t: "int", v: "1" })).toEqual({
      column: "id",
      op: "is_null",
    });
    expect(conditionFor("id", "eq", { t: "int", v: "1" })).toEqual({
      column: "id",
      op: "eq",
      value: { t: "int", v: "1" },
    });
  });

  it("describes a condition for its chip", () => {
    expect(describeCondition({ column: "name", op: "not_eq", value: text("Ada") })).toBe(
      "name ≠ 'Ada'",
    );
    expect(describeCondition({ column: "id", op: "eq", value: { t: "int", v: "7" } })).toBe(
      "id = 7",
    );
    expect(describeCondition({ column: "email", op: "is_null" })).toBe("email is NULL");
  });

  it("labels each choice with its description", () => {
    const labels = choicesFor("id", "integer", { t: "int", v: "7" }).map((c) => c.label);
    expect(labels).toEqual(["id = 7", "id ≠ 7", "id is NULL", "id is not NULL"]);
  });

  it("does not add the same condition twice", () => {
    const one = { column: "id", op: "is_null" as const };
    expect(addCondition([one], { ...one })).toEqual([one]);
    expect(addCondition([one], { column: "id", op: "is_not_null" })).toHaveLength(2);
  });
});
