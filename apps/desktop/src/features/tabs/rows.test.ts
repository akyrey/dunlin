import { sessionFor, sqliteProfile } from "../../test/fixtures";
import type { EditorTab } from "../editor/editorStore";
import { openTabRows, parseRowId, rowId } from "./rows";

const prod = { ...sqliteProfile({ color: "#ef4444" }), id: "prod", name: "Prod" };
const local = { ...sqliteProfile(), id: "local", name: "Local" };
const orders = { namespace: { catalog: null, schema: "shop" }, name: "orders" };

const editor = (tabId: string, text: string, savedQueryId: string | null) =>
  ({ tabId, title: `Tab ${tabId}`, text, savedQueryId }) as unknown as EditorTab;

const source = {
  profiles: [prod, local],
  sessions: { local: sessionFor(local, "s-local"), prod: sessionFor(prod, "s-prod") },
  activeConnectionId: "prod",
  workspaces: {
    "s-local": {
      views: [{ kind: "data" as const, key: "d", table: orders, match: [] }],
      active: "d",
    },
    "s-prod": {
      views: [
        { kind: "editor" as const, key: "e1" },
        { kind: "editor" as const, key: "e2" },
        { kind: "key" as const, key: "k", id: "a2V5", name: "session:1" },
      ],
      active: "e1",
    },
  },
  tabs: { e1: editor("e1", "SELECT 2", "q1"), e2: editor("e2", "SELECT 1", "q1") },
  savedQueries: [{ id: "q1", connectionId: null, name: "q", sql: "SELECT 1", updatedAt: 0 }],
};

describe("openTabRows", () => {
  it("lists every view, the active connection's first, each with its kind", () => {
    const rows = openTabRows(source);

    expect(rows.map((r) => [r.group?.label, r.marker, r.title, r.detail ?? null])).toEqual([
      ["Prod", "query", "Tab e1", null],
      ["Prod", "query", "Tab e2", null],
      ["Prod", "key", "session:1", null],
      ["Local", "data", "orders", "shop.orders"],
    ]);
    expect(rows[0]?.group?.color).toBe("#ef4444");
  });

  it("marks an editor tab whose text differs from its saved query", () => {
    const rows = openTabRows(source);
    expect(rows.map((r) => r.dirty ?? false)).toEqual([true, false, false, false]);
  });

  it("round-trips a row id to its session and view", () => {
    expect(parseRowId(rowId("s-prod", "e1"))).toEqual({ sessionId: "s-prod", key: "e1" });
    expect(parseRowId("not json")).toBeNull();
    expect(parseRowId("[1,2]")).toBeNull();
  });
});
