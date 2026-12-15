import { describe, expect, it } from "vitest";

import { type PresetState, isEmptyPreset, parsePreset, serializePreset } from "./presets";

const state: PresetState = {
  filter: "total > 100",
  conditions: [
    { column: "name", op: "starts_with", value: { t: "text", v: "50%_off" } },
    { column: "note", op: "is_null" },
  ],
  sort: [{ column: "total", descending: true }],
};

describe("filter presets", () => {
  it("reads back what it saved", () => {
    expect(parsePreset(serializePreset(state))).toEqual(state);
  });

  it("treats missing lists as empty", () => {
    expect(parsePreset('{"filter":"a = 1"}')).toEqual({
      filter: "a = 1",
      conditions: [],
      sort: [],
    });
  });

  it.each([
    ["not json", "{"],
    ["not an object", "[]"],
    ["a non-text filter", '{"filter":1}'],
    ["an unknown operator", '{"conditions":[{"column":"a","op":"like"}]}'],
    ["a value without a tag", '{"conditions":[{"column":"a","op":"eq","value":{"v":"1"}}]}'],
    ["a bad sort key", '{"sort":[{"column":"a"}]}'],
    ["a sort that is not a list", '{"sort":{"column":"a","descending":false}}'],
  ])("refuses %s", (_, text) => {
    expect(parsePreset(text)).toBeNull();
  });

  it("knows when there is nothing to save", () => {
    expect(isEmptyPreset({ filter: "  ", conditions: [], sort: [] })).toBe(true);
    expect(isEmptyPreset({ ...state, filter: "" })).toBe(false);
  });
});
