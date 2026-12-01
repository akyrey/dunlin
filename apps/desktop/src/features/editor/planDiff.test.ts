import type { PlanNode, PlanReport, ReportedHint } from "../../ipc";
import {
  compareMetrics,
  hintChanges,
  sameShape,
  stepChanges,
  tableAccess,
  verdict,
} from "./planDiff";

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

const report = (plan: PlanNode, patch: Partial<PlanReport> = {}): PlanReport => ({
  plan,
  measured: false,
  totalMs: null,
  hints: [],
  ...patch,
});

const hint = (path: number[], kind: ReportedHint["kind"]): ReportedHint => ({
  path,
  kind,
  message: `${kind} here`,
  index: null,
});

describe("compareMetrics", () => {
  it("compares time, rows and spills only when both plans were measured", () => {
    const a = report(step({ cost: 100, actualRows: 10, spilled: true, fullScan: true }), {
      measured: true,
      totalMs: 50,
      hints: [hint([], "full_scan")],
    });
    const b = report(step({ cost: 20, actualRows: 10 }), { measured: true, totalMs: 5 });

    const metrics = compareMetrics(a, b);

    expect(metrics.map((m) => [m.label, m.a, m.b])).toEqual([
      ["Time", 50, 5],
      ["Cost (estimated)", 100, 20],
      ["Rows", 10, 10],
      ["Full scans", 1, 0],
      ["Spills to disk", 1, 0],
      ["Hints", 1, 0],
    ]);
  });

  it("uses estimated rows and leaves out time when neither plan ran", () => {
    const a = report(step({ estimatedRows: 3 }));
    const b = report(step({ estimatedRows: 7 }));

    const labels = compareMetrics(a, b).map((m) => m.label);

    expect(labels).toEqual(["Rows (estimated)", "Full scans", "Hints"]);
  });

  it("leaves out time and rows when one plan ran and the other did not", () => {
    const a = report(step({ cost: 5, actualRows: 1, estimatedRows: 1 }), {
      measured: true,
      totalMs: 1,
    });
    const b = report(step({ cost: 6, estimatedRows: 1 }));

    const labels = compareMetrics(a, b).map((m) => m.label);

    expect(labels).toEqual(["Cost (estimated)", "Full scans", "Hints"]);
  });

  it("falls back to the root's time when the server gave no total", () => {
    const a = report(step({ actualTimeMs: 8 }), { measured: true });
    const b = report(step({ actualTimeMs: 2 }), { measured: true });

    expect(compareMetrics(a, b)[0]).toMatchObject({ label: "Time", a: 8, b: 2 });
  });
});

describe("verdict", () => {
  it("calls lower better, higher worse and small changes the same", () => {
    expect(verdict({ label: "Time", a: 10, b: 5, lowerIsBetter: true, count: false })).toBe(
      "better",
    );
    expect(verdict({ label: "Time", a: 10, b: 20, lowerIsBetter: true, count: false })).toBe(
      "worse",
    );
    expect(verdict({ label: "Time", a: 10, b: 10.5, lowerIsBetter: true, count: false })).toBe(
      "same",
    );
    expect(verdict({ label: "Hints", a: 1, b: 2, lowerIsBetter: true, count: true })).toBe("worse");
  });

  it("never judges rows, whose change is neither good nor bad", () => {
    expect(verdict({ label: "Rows", a: 1, b: 100, lowerIsBetter: null, count: false })).toBe(
      "changed",
    );
    expect(verdict({ label: "Rows", a: 1, b: 1, lowerIsBetter: null, count: false })).toBe("same");
  });

  it("treats any change from zero as a change", () => {
    expect(verdict({ label: "Time", a: 0, b: 3, lowerIsBetter: true, count: false })).toBe("worse");
  });
});

describe("tableAccess", () => {
  it("lines up each table's reads in both plans and marks what changed", () => {
    const a = report(
      step({
        operation: "Hash Join",
        children: [
          step({ operation: "Seq Scan", table: "people", fullScan: true, estimatedRows: 900 }),
          step({ operation: "Seq Scan", table: "orders", fullScan: true, estimatedRows: 50 }),
        ],
      }),
    );
    const b = report(
      step({
        operation: "Nested Loop",
        children: [
          step({ operation: "Index Scan", table: "people", estimatedRows: 1 }),
          step({ operation: "Seq Scan", table: "orders", fullScan: true, estimatedRows: 50 }),
          step({ operation: "Seq Scan", relation: "tags", fullScan: true }),
        ],
      }),
    );

    const rows = tableAccess(a, b);

    expect(rows).toEqual([
      {
        table: "orders",
        a: { operations: ["Seq Scan"], fullScan: true, rows: 50 },
        b: { operations: ["Seq Scan"], fullScan: true, rows: 50 },
        changed: false,
      },
      {
        table: "people",
        a: { operations: ["Seq Scan"], fullScan: true, rows: 900 },
        b: { operations: ["Index Scan"], fullScan: false, rows: 1 },
        changed: true,
      },
      {
        table: "tags",
        a: null,
        b: { operations: ["Seq Scan"], fullScan: true, rows: null },
        changed: true,
      },
    ]);
  });

  it("adds up a table read several times, over all loops when measured", () => {
    const plan = step({
      operation: "Nested Loop",
      children: [
        step({ operation: "Index Scan", table: "t", actualRows: 2, loops: 10 }),
        step({ operation: "Seq Scan", table: "t", actualRows: 5, loops: 1 }),
      ],
    });
    const measured = report(plan, { measured: true });

    const [row] = tableAccess(measured, measured);

    expect(row?.a).toEqual({ operations: ["Index Scan", "Seq Scan"], fullScan: false, rows: 25 });
    expect(row?.changed).toBe(false);
  });
});

describe("hintChanges", () => {
  it("lists hints that went away and hints that are new, by kind and table", () => {
    const a = report(
      step({
        operation: "Hash Join",
        children: [step({ table: "people" }), step({ table: "orders" })],
      }),
      { hints: [hint([0], "full_scan"), hint([1], "full_scan"), hint([], "hottest")] },
    );
    const b = report(step({ operation: "Nested Loop", children: [step({ table: "orders" })] }), {
      hints: [hint([0], "full_scan"), hint([0], "hottest"), hint([0], "many_loops")],
    });

    const changes = hintChanges(a, b);

    expect(changes).toEqual([
      { side: "resolved", kind: "full_scan", table: "people", message: "full_scan here" },
      { side: "new", kind: "many_loops", table: "orders", message: "many_loops here" },
    ]);
  });
});

describe("sameShape and stepChanges", () => {
  const before = step({
    operation: "Hash Join",
    cost: 100,
    actualTimeMs: 40,
    children: [
      step({ operation: "Seq Scan", cost: 80, actualTimeMs: 30 }),
      step({ operation: "Hash", cost: 10, actualTimeMs: 5 }),
    ],
  });
  const after = step({
    operation: "Hash Join",
    cost: 30,
    actualTimeMs: 4,
    children: [
      step({ operation: "Index Scan", cost: 10, actualTimeMs: 1 }),
      step({ operation: "Hash", cost: 10.5, actualTimeMs: 5.2 }),
    ],
  });

  it("knows plans with the same tree of steps from plans with different trees", () => {
    expect(sameShape(before, after)).toBe(true);
    expect(sameShape(before, step({ children: [step({})] }))).toBe(false);
    expect(sameShape(before, step({ children: [step({}), step({ children: [step({})] })] }))).toBe(
      false,
    );
  });

  it("marks changed operations and times on the second plan's steps", () => {
    const changes = stepChanges(before, after, true);

    expect(changes.get("")).toEqual([{ text: "time −90%", verdict: "better" }]);
    expect(changes.get("0")).toEqual([
      { text: "was Seq Scan", verdict: "changed" },
      { text: "time −97%", verdict: "better" },
    ]);
    expect(changes.has("1")).toBe(false);
  });

  it("compares costs when the plans were not measured", () => {
    const changes = stepChanges(before, after, false);

    expect(changes.get("")).toEqual([{ text: "cost −70%", verdict: "better" }]);
    expect(changes.get("1")).toBeUndefined();
  });

  it("marks a slower step as worse", () => {
    const changes = stepChanges(after, before, true);

    expect(changes.get("")).toEqual([{ text: "time +900%", verdict: "worse" }]);
  });
});
