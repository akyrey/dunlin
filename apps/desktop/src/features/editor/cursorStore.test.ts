import { EditorSelection, EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { cursorInfo, describeCursor as describe_ } from "@roost/editor";

import { useCursor } from "./cursorStore";

const describeCursor = (state: EditorState) => describe_(cursorInfo(state));

const at = (doc: string, anchor: number, head = anchor) =>
  EditorState.create({ doc, selection: EditorSelection.single(anchor, head) });

describe("describeCursor", () => {
  it("gives the line and column, counting from one", () => {
    expect(describeCursor(at("SELECT 1;\nSELECT 22;", 0))).toBe("Ln 1, Col 1");
    expect(describeCursor(at("SELECT 1;\nSELECT 22;", 14))).toBe("Ln 2, Col 5");
  });

  it("adds the selection's size, in code points and lines", () => {
    expect(describeCursor(at("ab\ncd\nef", 1, 7))).toBe("Ln 3, Col 2 (6 chars, 3 lines)");
    expect(describeCursor(at("x 😀 y", 0, 4))).toBe("Ln 1, Col 4 (3 chars, 1 line)");
    expect(describeCursor(at("abc", 2, 3))).toBe("Ln 1, Col 4 (1 char, 1 line)");
  });
});

describe("useCursor", () => {
  it("clears only its owner's text", () => {
    useCursor.getState().show("a", "Ln 1, Col 1");
    useCursor.getState().clear("b");
    expect(useCursor.getState().text).toBe("Ln 1, Col 1");
    useCursor.getState().clear("a");
    expect(useCursor.getState().text).toBeNull();
  });
});
