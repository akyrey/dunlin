import { render, screen } from "@testing-library/react";

import { sessionFor, sqliteProfile } from "../test/fixtures";
import { useSelectionSummary } from "../features/grid/summaryStore";
import { useCursor } from "../features/editor/cursorStore";
import userEvent from "@testing-library/user-event";

import { useSessions } from "../features/sessions/sessionsStore";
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

  it("asks to unlock writes from the read-only badge", async () => {
    const profile = sqliteProfile({ readOnly: true });
    render(<StatusBar profile={profile} session={sessionFor(profile)} result={null} />);

    await userEvent.click(screen.getByRole("button", { name: "read-only" }));

    expect(useSessions.getState().unlocking).toBe(profile.id);
    useSessions.getState().askUnlock(null);
  });

  it("marks an unlocked session and offers to lock it", () => {
    const profile = sqliteProfile({ readOnly: true });
    const session = { ...sessionFor(profile), readOnly: false };
    render(<StatusBar profile={profile} session={session} result={null} />);

    expect(screen.getByText("writes unlocked")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Lock" })).toBeInTheDocument();
    expect(screen.queryByText("read-only")).toBeNull();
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
