import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { PlanNode, PlanReport, ReportedHint } from "../../ipc";
import { PlanPanel } from "./PlanPanel";
import { usePlanCompare } from "./planCompareStore";

const step = (patch: Partial<PlanNode>): PlanNode => ({
  operation: "Seq Scan",
  relation: null,
  estimatedRows: null,
  details: [],
  cost: null,
  children: [],
  actualRows: null,
  loops: null,
  actualTimeMs: null,
  rowsRead: null,
  fullScan: false,
  table: null,
  filter: null,
  spilled: false,
  ...patch,
});

const fullScanHint: ReportedHint = {
  path: [0],
  kind: "full_scan",
  message: "Reads every row of people (about 20000).",
  index: null,
};

/** Before an index: the scan reads the whole table. */
const before: PlanReport = {
  plan: step({
    operation: "Hash Join",
    cost: 100,
    actualRows: 5,
    loops: 1,
    actualTimeMs: 40,
    children: [
      step({
        operation: "Seq Scan",
        table: "people",
        fullScan: true,
        actualRows: 20_000,
        loops: 1,
        actualTimeMs: 30,
      }),
      step({ operation: "Hash", actualRows: 3, loops: 1, actualTimeMs: 1 }),
    ],
  }),
  measured: true,
  totalMs: 40,
  hints: [fullScanHint],
};

/** After an index: the same tree, reading by index. */
const after: PlanReport = {
  plan: step({
    operation: "Hash Join",
    cost: 30,
    actualRows: 5,
    loops: 1,
    actualTimeMs: 4,
    children: [
      step({ operation: "Index Scan", table: "people", actualRows: 5, loops: 1, actualTimeMs: 1 }),
      step({ operation: "Hash", actualRows: 3, loops: 1, actualTimeMs: 1 }),
    ],
  }),
  measured: true,
  totalMs: 4,
  hints: [],
};

/** A different query: another tree altogether. */
const rewritten: PlanReport = {
  plan: step({ operation: "Index Scan", table: "people", cost: 8, actualRows: 5, loops: 1 }),
  measured: true,
  totalMs: 2,
  hints: [],
};

function show(report: PlanReport, sql = "SELECT * FROM people") {
  return render(
    <PlanPanel explained={{ sql, report, analyzed: true }} sessionId="s1" tabTitle="Query 1" />,
  );
}

describe("PlanPanel", () => {
  beforeEach(() => {
    usePlanCompare.setState({ pins: {} });
  });

  it("pins the shown plan for comparison and unpins it", async () => {
    show(before);

    await userEvent.click(screen.getByRole("button", { name: "Pin for comparison" }));

    expect(usePlanCompare.getState().pins.s1?.report).toBe(before);
    expect(screen.getByText(/Pinned as A/)).toBeInTheDocument();
    expect(screen.getByRole("tree", { name: "Query plan" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Unpin" }));

    expect(usePlanCompare.getState().pins).toEqual({});
    expect(screen.getByRole("button", { name: "Pin for comparison" })).toBeInTheDocument();
  });

  it("compares a new plan of the same query with the pinned one, step by step", () => {
    usePlanCompare
      .getState()
      .pin("s1", { sql: "SELECT * FROM people", report: before, analyzed: true, tab: "Query 1" });

    show(after);

    const summary = screen.getByRole("table", { name: "Plan comparison" });
    const time = within(summary).getByRole("row", { name: /^Time/ });
    expect(time).toHaveTextContent("40 ms");
    expect(time).toHaveTextContent("4 ms");
    expect(time).toHaveTextContent("−90%");
    expect(within(summary).getByRole("row", { name: /^Full scans/ })).toHaveTextContent("−1");

    const tables = screen.getByRole("table", { name: "Tables read" });
    const people = within(tables).getByRole("row", { name: /^people/ });
    expect(people).toHaveTextContent("Seq Scan (full scan)");
    expect(people).toHaveTextContent("Index Scan");

    expect(screen.getByLabelText(/Resolved: Reads every row of people/)).toBeInTheDocument();

    const current = screen.getByRole("tree", { name: "Current plan (B)" });
    const scan = within(current).getAllByRole("treeitem")[1];
    if (!scan) throw new Error("no scan step");
    expect(within(scan).getByText("was Seq Scan")).toBeInTheDocument();
    expect(within(scan).getByText("time −97%")).toBeInTheDocument();
    expect(screen.getByRole("tree", { name: "Pinned plan (A)" })).toBeInTheDocument();
    expect(screen.getByText(/one run of each statement/)).toBeInTheDocument();
  });

  it("shows plans of different queries side by side without step changes", () => {
    usePlanCompare
      .getState()
      .pin("s1", { sql: "SELECT * FROM people", report: before, analyzed: true, tab: "Query 1" });

    show(rewritten, "SELECT * FROM people WHERE id = 1");

    expect(screen.getByText(/have different steps/)).toBeInTheDocument();
    const current = screen.getByRole("tree", { name: "Current plan (B)" });
    expect(within(current).queryByText(/^was /)).toBeNull();
    expect(screen.getByText(/SELECT \* FROM people WHERE id = 1/)).toBeInTheDocument();
  });

  it("switches between the comparison and the plan alone", async () => {
    usePlanCompare
      .getState()
      .pin("s1", { sql: "SELECT 1", report: before, analyzed: true, tab: "Query 2" });
    show(after);

    await userEvent.click(screen.getByRole("button", { name: "Plan only" }));

    expect(screen.queryByRole("table", { name: "Plan comparison" })).toBeNull();
    expect(screen.getByRole("tree", { name: "Query plan" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Compare with A" }));

    expect(screen.getByRole("table", { name: "Plan comparison" })).toBeInTheDocument();
    expect(screen.getByText(/A · Query 2/)).toBeInTheDocument();
  });

  it("says when only one of the plans was measured", () => {
    usePlanCompare.getState().pin("s1", {
      sql: "SELECT 1",
      report: { ...before, measured: false, totalMs: null },
      analyzed: false,
      tab: "Query 1",
    });

    show(after);

    expect(screen.getByText(/only one of the plans was measured/i)).toBeInTheDocument();
    const summary = screen.getByRole("table", { name: "Plan comparison" });
    expect(within(summary).queryByRole("row", { name: /^Time/ })).toBeNull();
  });
});
