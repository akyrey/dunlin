/** Comparing two query plans (D-047): summary numbers, how each table is read, hints that went
 * away or appeared, and, when both plans have the same tree of steps, what changed per step.
 * Pure: everything here works on `PlanReport`s and runs nothing. */
import type { HintKind, PlanNode, PlanReport } from "../../ipc";

/** Changes smaller than this share of the first value count as "the same". */
export const SAME_WITHIN = 0.1;

/** One number of both plans. `lowerIsBetter` is null when a change is neither good nor bad. */
export type Metric = {
  label: string;
  a: number;
  b: number;
  lowerIsBetter: boolean | null;
  /** A count of things (full scans, hints): any difference is a change. */
  count: boolean;
};

export type Verdict = "better" | "worse" | "same" | "changed";

/** How one table is read in one plan. */
export type Access = { operations: string[]; fullScan: boolean; rows: number | null };

export type TableAccess = {
  table: string;
  a: Access | null;
  b: Access | null;
  changed: boolean;
};

export type HintChange = {
  side: "resolved" | "new";
  kind: HintKind;
  table: string | null;
  message: string;
};

export type StepChange = { text: string; verdict: Verdict };

function steps(node: PlanNode): PlanNode[] {
  return [node, ...node.children.flatMap(steps)];
}

function nodeAt(plan: PlanNode, path: number[]): PlanNode | null {
  return path.reduce<PlanNode | null>((node, i) => node?.children[i] ?? null, plan);
}

function tableOf(node: PlanNode | null): string | null {
  return node?.table ?? node?.relation ?? null;
}

function totalTime(report: PlanReport): number | null {
  return report.totalMs ?? report.plan.actualTimeMs;
}

function metric(
  label: string,
  a: number | null,
  b: number | null,
  lowerIsBetter: boolean | null,
  count = false,
): Metric[] {
  return a === null || b === null ? [] : [{ label, a, b, lowerIsBetter, count }];
}

/** The numbers both plans have in the same terms: measured numbers only when both ran. */
export function compareMetrics(a: PlanReport, b: PlanReport): Metric[] {
  const bothMeasured = a.measured && b.measured;
  const neitherMeasured = !a.measured && !b.measured;
  const count = (report: PlanReport, test: (node: PlanNode) => boolean) =>
    steps(report.plan).filter(test).length;
  return [
    ...(bothMeasured ? metric("Time", totalTime(a), totalTime(b), true) : []),
    ...metric("Cost (estimated)", a.plan.cost, b.plan.cost, true),
    ...(bothMeasured ? metric("Rows", a.plan.actualRows, b.plan.actualRows, null) : []),
    ...(neitherMeasured
      ? metric("Rows (estimated)", a.plan.estimatedRows, b.plan.estimatedRows, null)
      : []),
    ...metric(
      "Full scans",
      count(a, (n) => n.fullScan),
      count(b, (n) => n.fullScan),
      true,
      true,
    ),
    ...(bothMeasured
      ? metric(
          "Spills to disk",
          count(a, (n) => n.spilled),
          count(b, (n) => n.spilled),
          true,
          true,
        )
      : []),
    ...metric("Hints", a.hints.length, b.hints.length, true, true),
  ];
}

/** Whether going from `a` to `b` is better, worse, the same, or a change that is neither. */
export function verdict(m: Metric): Verdict {
  const same = m.count || m.a === 0 ? m.a === m.b : Math.abs(m.b - m.a) / m.a < SAME_WITHIN;
  if (same) return "same";
  if (m.lowerIsBetter === null) return "changed";
  return m.b < m.a === m.lowerIsBetter ? "better" : "worse";
}

/** "−90%", "+900%": the change from `a` to `b`, or null from zero. */
export function percentChange(a: number, b: number): string | null {
  if (a === 0) return null;
  const pct = Math.round(((b - a) / a) * 100);
  return pct < 0 ? `−${Math.abs(pct)}%` : `+${pct}%`;
}

function rowsOf(node: PlanNode, measured: boolean): number | null {
  if (!measured) return node.estimatedRows;
  return node.actualRows === null ? null : node.actualRows * (node.loops ?? 1);
}

function accessByTable(report: PlanReport): Map<string, Access> {
  const byTable = new Map<string, Access>();
  for (const node of steps(report.plan)) {
    const table = tableOf(node);
    if (table === null) continue;
    const rows = rowsOf(node, report.measured);
    const seen = byTable.get(table);
    byTable.set(table, {
      operations: [...(seen?.operations ?? []), node.operation],
      fullScan: (seen?.fullScan ?? false) || node.fullScan,
      rows: rows === null ? (seen?.rows ?? null) : (seen?.rows ?? 0) + rows,
    });
  }
  return byTable;
}

function sameAccess(a: Access | null, b: Access | null): boolean {
  return (
    a !== null &&
    b !== null &&
    a.fullScan === b.fullScan &&
    a.operations.join("\n") === b.operations.join("\n")
  );
}

/** Each table either plan reads, by name, with how each plan reads it. */
export function tableAccess(a: PlanReport, b: PlanReport): TableAccess[] {
  const inA = accessByTable(a);
  const inB = accessByTable(b);
  const tables = [...new Set([...inA.keys(), ...inB.keys()])].sort();
  return tables.map((table) => {
    const accessA = inA.get(table) ?? null;
    const accessB = inB.get(table) ?? null;
    return { table, a: accessA, b: accessB, changed: !sameAccess(accessA, accessB) };
  });
}

/** Hints are matched by kind and table, since paths move when the plan does. "Slowest step"
 * is left out: every plan has one. */
function hintsByKey(report: PlanReport): Map<string, HintChange> {
  const byKey = new Map<string, HintChange>();
  for (const hint of report.hints) {
    if (hint.kind === "hottest") continue;
    const table = tableOf(nodeAt(report.plan, hint.path));
    const key = `${hint.kind}\n${table ?? ""}`;
    if (!byKey.has(key)) {
      byKey.set(key, { side: "resolved", kind: hint.kind, table, message: hint.message });
    }
  }
  return byKey;
}

/** Hints of `a` that `b` no longer has, then hints only `b` has. */
export function hintChanges(a: PlanReport, b: PlanReport): HintChange[] {
  const inA = hintsByKey(a);
  const inB = hintsByKey(b);
  const resolved = [...inA].filter(([key]) => !inB.has(key)).map(([, h]) => h);
  const added = [...inB]
    .filter(([key]) => !inA.has(key))
    .map(([, h]) => ({ ...h, side: "new" as const }));
  return [...resolved, ...added];
}

/** Both trees have the same steps in the same places, whatever the steps do. */
export function sameShape(a: PlanNode, b: PlanNode): boolean {
  return (
    a.children.length === b.children.length &&
    a.children.every((child, i) => {
      const other = b.children[i];
      return other !== undefined && sameShape(child, other);
    })
  );
}

function changesAt(a: PlanNode, b: PlanNode, measured: boolean): StepChange[] {
  const label = measured ? "time" : "cost";
  const valueA = measured ? a.actualTimeMs : a.cost;
  const valueB = measured ? b.actualTimeMs : b.cost;
  const operation: StepChange[] =
    a.operation === b.operation ? [] : [{ text: `was ${a.operation}`, verdict: "changed" }];
  if (valueA === null || valueB === null) return operation;
  const v = verdict({ label, a: valueA, b: valueB, lowerIsBetter: true, count: false });
  const pct = percentChange(valueA, valueB);
  return v === "same" || pct === null
    ? operation
    : [...operation, { text: `${label} ${pct}`, verdict: v }];
}

/** What changed per step from `a` to `b`, by path ("" for the root, "0.1" below), for plans of
 * the same shape. Times when both were measured, costs otherwise. */
export function stepChanges(
  a: PlanNode,
  b: PlanNode,
  measured: boolean,
  path: number[] = [],
): Map<string, StepChange[]> {
  const here = changesAt(a, b, measured);
  const below = a.children.flatMap((child, i) => {
    const other = b.children[i];
    return other ? [...stepChanges(child, other, measured, [...path, i])] : [];
  });
  return new Map(here.length > 0 ? [[path.join("."), here], ...below] : below);
}
