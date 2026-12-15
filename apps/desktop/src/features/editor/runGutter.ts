/** Run markers in the gutter and run-and-advance (task 11.13). */
import type { Extension, RangeSetBuilder as Builder } from "@codemirror/state";
import { RangeSetBuilder } from "@codemirror/state";
import { EditorView, GutterMarker, gutter } from "@codemirror/view";

import { type Span, statementAt } from "../../lib/text";

/** The start of the statement after the one at `cursor`, or `null` when there is none. */
export function nextStatementStart(ranges: readonly Span[], cursor: number): number | null {
  const current = statementAt([...ranges], cursor);
  if (!current) return null;
  return ranges.find((r) => r.start >= current.end)?.start ?? null;
}

class RunMarker extends GutterMarker {
  constructor(
    readonly line: number,
    readonly start: number,
    private readonly onRun: (start: number) => void,
  ) {
    super();
  }

  override eq(other: RunMarker): boolean {
    return other.line === this.line && other.start === this.start && other.onRun === this.onRun;
  }

  override toDOM(): Node {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cm-runMarker";
    button.textContent = "▶";
    button.title = "Run this statement";
    button.setAttribute("aria-label", `Run the statement on line ${String(this.line)}`);
    // The marker knows its statement, so a click needs no position lookup.
    button.addEventListener("mousedown", (event) => {
      event.preventDefault();
    });
    button.addEventListener("click", () => {
      this.onRun(this.start);
    });
    return button;
  }
}

/** Styled here rather than in `@roost/editor`'s theme: the gutter is Dunlin's. */
const markerTheme = EditorView.baseTheme({
  ".cm-runGutter .cm-gutterElement": { padding: "0 2px" },
  ".cm-runMarker": {
    border: "none",
    background: "none",
    padding: "0",
    cursor: "pointer",
    fontSize: "9px",
    lineHeight: "inherit",
    opacity: "0.45",
  },
  ".cm-runMarker:hover, .cm-runMarker:focus-visible": { opacity: "1" },
  "&dark .cm-runMarker": { color: "#4ade80" },
  "&light .cm-runMarker": { color: "#16a34a" },
});

/**
 * A gutter with a run marker on the first line of each statement. `rangesOf` reads the
 * statement ranges from the state (they are empty while the text is being split again);
 * `onRun` gets the start of the clicked statement.
 */
export function runGutter(
  rangesOf: (view: EditorView) => readonly Span[],
  onRun: (start: number) => void,
): Extension {
  return [
    markerTheme,
    gutter({
      class: "cm-runGutter",
      markers: (view) => {
        const builder: Builder<GutterMarker> = new RangeSetBuilder<GutterMarker>();
        const length = view.state.doc.length;
        let lastLine = 0;
        for (const range of rangesOf(view)) {
          if (range.start > length) break;
          const line = view.state.doc.lineAt(range.start);
          // One marker per line, even with several statements on it.
          if (line.number === lastLine) continue;
          lastLine = line.number;
          builder.add(line.from, line.from, new RunMarker(line.number, range.start, onRun));
        }
        return builder.finish();
      },
    }),
  ];
}
