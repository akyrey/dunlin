import { describe, expect, it } from "vitest";

import { nextStatementStart } from "./runGutter";

// "SELECT 1;\n\nSELECT 2;\nSELECT 3;"
const ranges = [
  { start: 0, end: 9 },
  { start: 11, end: 20 },
  { start: 21, end: 30 },
];

describe("run gutter", () => {
  it("finds the next statement after the one at the cursor", () => {
    expect(nextStatementStart(ranges, 3)).toBe(11);
    expect(nextStatementStart(ranges, 11)).toBe(21);
    // Between statements the cursor belongs to the one before.
    expect(nextStatementStart(ranges, 10)).toBe(11);
  });

  it("stays put after the last statement or without ranges", () => {
    expect(nextStatementStart(ranges, 25)).toBeNull();
    expect(nextStatementStart([], 0)).toBeNull();
  });
});
