import type { ReactNode } from "react";

import type { PlanReport } from "../../ipc";
import {
  type Access,
  type Metric,
  type Verdict,
  compareMetrics,
  hintChanges,
  percentChange,
  sameShape,
  stepChanges,
  tableAccess,
  verdict,
} from "./planDiff";
import type { PinnedPlan } from "./planCompareStore";
import { formatMs, formatNumber } from "./planFormat";
import { PlanTree } from "./PlanView";

/** The plan a tab shows, as the comparison's B side. */
export type ShownPlan = { sql: string; report: PlanReport; analyzed: boolean };

const VERDICT_STYLE: Record<Verdict, string> = {
  better: "text-emerald-300",
  worse: "text-rose-300",
  changed: "text-sky-300",
  same: "text-zinc-500",
};

/** The pinned plan (A) next to the tab's plan (B), D-047: summary numbers, how each table is
 * read, hints that went away or appeared, and both trees. When the trees have the same steps
 * (the same query before and after a change), B's steps are marked with what changed. */
export function PlanCompare({
  pinned,
  shown,
  sessionId,
}: {
  pinned: PinnedPlan;
  shown: ShownPlan;
  sessionId: string;
}) {
  const a = pinned.report;
  const b = shown.report;
  const aligned = sameShape(a.plan, b.plan);
  const changes = aligned ? stepChanges(a.plan, b.plan, a.measured && b.measured) : undefined;
  return (
    <div className="h-full space-y-3 overflow-auto px-3 py-2 text-xs">
      <div className="space-y-0.5 font-mono text-[11px] text-zinc-500">
        <Heading side="A" title={pinned.tab} plan={pinned} />
        <Heading side="B" title="this tab" plan={shown} />
      </div>
      <Summary metrics={compareMetrics(a, b)} />
      <p className="text-zinc-500">{measurementNote(a, b)}</p>
      <TablesRead a={a} b={b} />
      <HintChanges a={a} b={b} />
      {!aligned && (
        <p className="text-zinc-500">
          The plans have different steps, so they are shown side by side without per-step changes.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <TreeColumn heading="A (pinned)">
          <PlanTree
            report={a}
            analyzed={pinned.analyzed}
            sessionId={sessionId}
            label="Pinned plan (A)"
          />
        </TreeColumn>
        <TreeColumn heading="B (this tab)">
          <PlanTree
            report={b}
            analyzed={shown.analyzed}
            sessionId={sessionId}
            label="Current plan (B)"
            changes={changes}
          />
        </TreeColumn>
      </div>
    </div>
  );
}

function Heading({ side, title, plan }: { side: string; title: string; plan: ShownPlan }) {
  const text = `${side} · ${title} · ${plan.analyzed ? "EXPLAIN ANALYZE" : "EXPLAIN"} ${plan.sql}`;
  return (
    <p className="truncate" title={plan.sql}>
      {text}
    </p>
  );
}

function measurementNote(a: PlanReport, b: PlanReport): string {
  if (a.measured && b.measured) {
    return "Times come from one run of each statement. Caching can make a first run slower, so explain analyze both again before trusting a small difference.";
  }
  if (a.measured || b.measured) {
    return "Only one of the plans was measured, so only estimates and counts are compared.";
  }
  return "Both plans are the server's estimates; nothing ran.";
}

function formatValue(m: Metric, value: number): string {
  return m.label === "Time" ? formatMs(value) : formatNumber(value);
}

function formatChange(m: Metric): string {
  if (m.count) {
    const delta = m.b - m.a;
    return delta === 0 ? "" : delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`;
  }
  return m.a === m.b ? "" : (percentChange(m.a, m.b) ?? "new");
}

function Summary({ metrics }: { metrics: Metric[] }) {
  return (
    <table aria-label="Plan comparison" className="w-full max-w-xl">
      <thead className="text-left text-zinc-500">
        <tr>
          <th className="font-normal">Metric</th>
          <th className="text-right font-normal">A</th>
          <th className="text-right font-normal">B</th>
          <th className="text-right font-normal">Change</th>
        </tr>
      </thead>
      <tbody>
        {metrics.map((m) => (
          <tr key={m.label}>
            <th scope="row" className="text-left font-normal text-zinc-300">
              {m.label}
            </th>
            <td className="text-right text-zinc-300">{formatValue(m, m.a)}</td>
            <td className="text-right text-zinc-300">{formatValue(m, m.b)}</td>
            <td className={`text-right ${VERDICT_STYLE[verdict(m)]}`}>{formatChange(m)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function describeAccess(access: Access | null): string {
  if (!access) return "not read";
  const rows = access.rows === null ? "" : ` · rows ${formatNumber(access.rows)}`;
  return `${access.operations.join(", ")}${access.fullScan ? " (full scan)" : ""}${rows}`;
}

function TablesRead({ a, b }: { a: PlanReport; b: PlanReport }) {
  const rows = tableAccess(a, b);
  if (rows.length === 0) return null;
  return (
    <table aria-label="Tables read" className="w-full">
      <thead className="text-left text-zinc-500">
        <tr>
          <th className="font-normal">Table</th>
          <th className="font-normal">A</th>
          <th className="font-normal">B</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.table} className={row.changed ? "text-sky-200" : "text-zinc-400"}>
            <th scope="row" className="pr-3 text-left font-mono font-normal">
              {row.table}
            </th>
            <td className="pr-3">{describeAccess(row.a)}</td>
            <td>{describeAccess(row.b)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function HintChanges({ a, b }: { a: PlanReport; b: PlanReport }) {
  const changes = hintChanges(a, b);
  if (changes.length === 0) return null;
  return (
    <ul aria-label="Hint changes" className="space-y-0.5">
      {changes.map((change, i) => {
        const label = change.side === "resolved" ? "Resolved" : "New";
        return (
          <li
            key={i}
            aria-label={`${label}: ${change.message}`}
            className={change.side === "resolved" ? "text-emerald-300" : "text-amber-200"}
          >
            {label}: {change.message}
          </li>
        );
      })}
    </ul>
  );
}

function TreeColumn({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section className="min-w-0 overflow-x-auto rounded border border-zinc-800 p-1">
      <h3 className="px-1 pb-1 text-[11px] text-zinc-500">{heading}</h3>
      {children}
    </section>
  );
}
