import { render, screen } from "@testing-library/react";

import { sessionFor, sqliteProfile } from "../test/fixtures";
import { useSelectionSummary } from "../features/grid/summaryStore";
import { useCursor } from "../features/editor/cursorStore";
import { StatusBar } from "./StatusBar";

describe("StatusBar", () => {
  it("says when nothing is open", () => {
    render(<StatusBar profile={null} session={null} result={null} />);

    expect(screen.getByText("No connection open")).toBeInTheDocument();
  });

  it("shows the connection, read-only badge and result summary", () => {
    const profile = sqliteProfile({ readOnly: true });
    const result = {
      outcome: { kind: "rows" as const, columns: [], rows: [[]], truncated: true },
      elapsedMs: 4,
      statementClass: "read" as const,
      source: null,
    };

    render(<StatusBar profile={profile} session={sessionFor(profile)} result={result} />);

    expect(screen.getByText("Local")).toBeInTheDocument();
    expect(screen.getByText("read-only")).toBeInTheDocument();
    expect(screen.getByText("1+ row · 4 ms")).toBeInTheDocument();
  });

  it("summarises affected rows", () => {
    const result = {
      outcome: { kind: "affected" as const, rows: "3" },
      elapsedMs: 1,
      statementClass: "write" as const,
      source: null,
    };

    render(<StatusBar profile={sqliteProfile()} session={null} result={result} />);

    expect(screen.getByText("3 affected · 1 ms")).toBeInTheDocument();
  });

  it("shows the summary of the selected cells", () => {
    useSelectionSummary.getState().show("grid", "2 values · Sum 3");
    render(<StatusBar profile={null} session={null} result={null} />);

    expect(screen.getByRole("status", { name: "Selection" })).toHaveTextContent("2 values · Sum 3");
    useSelectionSummary.getState().clear("other");
    expect(useSelectionSummary.getState().text).toBe("2 values · Sum 3");
    useSelectionSummary.getState().clear("grid");
    expect(useSelectionSummary.getState().text).toBeNull();
  });

  it("shows the focused editor's cursor", () => {
    useCursor.getState().show("editor", "Ln 2, Col 5 (3 chars, 1 line)");
    render(<StatusBar profile={null} session={null} result={null} />);

    expect(screen.getByRole("status", { name: "Cursor" })).toHaveTextContent("Ln 2, Col 5");
    useCursor.getState().clear("editor");
  });
});
