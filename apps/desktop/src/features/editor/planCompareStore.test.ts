import type { PlanReport } from "../../ipc";
import { usePlanCompare } from "./planCompareStore";

const report: PlanReport = {
  plan: {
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
  },
  measured: false,
  totalMs: null,
  hints: [],
};

describe("planCompareStore", () => {
  beforeEach(() => {
    usePlanCompare.setState({ pins: {} });
  });

  it("keeps one pinned plan per session, replacing the previous one", () => {
    usePlanCompare
      .getState()
      .pin("s1", { sql: "SELECT 1", report, analyzed: false, tab: "Query 1" });
    usePlanCompare
      .getState()
      .pin("s1", { sql: "SELECT 2", report, analyzed: true, tab: "Query 2" });
    usePlanCompare
      .getState()
      .pin("s2", { sql: "SELECT 3", report, analyzed: false, tab: "Query 1" });

    const { pins } = usePlanCompare.getState();

    expect(pins.s1).toMatchObject({ sql: "SELECT 2", analyzed: true, tab: "Query 2" });
    expect(pins.s2?.sql).toBe("SELECT 3");
  });

  it("forgets the pin when unpinned or when the session ends", () => {
    usePlanCompare.getState().pin("s1", { sql: "SELECT 1", report, analyzed: false, tab: "Q" });
    usePlanCompare.getState().pin("s2", { sql: "SELECT 1", report, analyzed: false, tab: "Q" });

    usePlanCompare.getState().unpin("s1");
    usePlanCompare.getState().dropSession("s2");

    expect(usePlanCompare.getState().pins).toEqual({});
  });
});
