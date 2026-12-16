/** A tab's database (D-046): chosen per tab, restored lazily, and following `USE`. */
import type { QueryResult, StatementRange } from "../../ipc";
import * as ipc from "../../ipc";
import { postgresProfile, sessionFor } from "../../test/fixtures";
import { useSessions } from "../sessions/sessionsStore";
import { useWorkspace } from "../workspace/workspaceStore";
import { useEditor } from "./editorStore";

vi.mock("../../ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../ipc")>();
  return {
    ...actual,
    queryExecute: vi.fn(),
    sqlSplit: vi.fn(),
    tabClose: vi.fn(),
    tabNamespace: vi.fn(),
    tabNamespaceSet: vi.fn(),
    transactionStatus: vi.fn(),
  };
});

const queryExecute = vi.mocked(ipc.queryExecute);
const sqlSplit = vi.mocked(ipc.sqlSplit);
const tabClose = vi.mocked(ipc.tabClose);
const tabNamespace = vi.mocked(ipc.tabNamespace);
const tabNamespaceSet = vi.mocked(ipc.tabNamespaceSet);
const transactionStatus = vi.mocked(ipc.transactionStatus);

const SESSION = "s1";
const shop = { catalog: null, schema: "shop" };
const audit = { catalog: null, schema: "audit" };

const result = (statementClass: QueryResult["statementClass"]): QueryResult => ({
  outcome: { kind: "affected", rows: "0" },
  elapsedMs: 1,
  statementClass,
  source: null,
});

const whole = (text: string): StatementRange[] => [
  { start: 0, end: text.length, danger: null, affected: null },
];
const cursor = { from: 0, to: 0, head: 0 };
const tab = (tabId: string) => {
  const state = useEditor.getState().tabs[tabId];
  if (!state) throw new Error("no tab");
  return state;
};

function openSession(multipleDatabases: boolean) {
  const base = sessionFor(postgresProfile({ id: "my1", driver: "mysql" }), SESSION);
  const session = { ...base, capabilities: { ...base.capabilities, multipleDatabases } };
  useSessions.setState({ sessions: { my1: session }, activeConnectionId: "my1" });
}

beforeEach(() => {
  useEditor.setState({ tabs: {} });
  useWorkspace.setState({ workspaces: {} });
  for (const mock of [queryExecute, sqlSplit, tabClose, tabNamespace, tabNamespaceSet]) {
    mock.mockReset();
  }
  sqlSplit.mockImplementation((_session, text) => Promise.resolve(whole(text)));
  queryExecute.mockResolvedValue(result("read"));
  transactionStatus.mockResolvedValue({ manual: false, open: false });
  tabNamespaceSet.mockResolvedValue();
  openSession(true);
});

describe("a tab's database", () => {
  it("is chosen through the backend and kept on the tab", async () => {
    // Arrange
    const tabId = useEditor.getState().openTab(SESSION);

    // Act
    await useEditor.getState().setNamespace(tabId, shop);

    // Assert
    expect(tabNamespaceSet).toHaveBeenCalledWith(SESSION, tabId, shop);
    expect(tab(tabId)).toMatchObject({ namespace: shop, namespaceApplied: true });
  });

  it("keeps the old database when the backend refuses the new one", async () => {
    // Arrange
    const tabId = useEditor.getState().openTab(SESSION, { namespace: shop });
    tabNamespaceSet.mockRejectedValueOnce({ code: "connect", message: "Unknown database" });

    // Act
    const choosing = useEditor.getState().setNamespace(tabId, audit);

    // Assert
    await expect(choosing).rejects.toMatchObject({ message: "Unknown database" });
    expect(tab(tabId).namespace).toEqual(shop);
  });

  it("of a restored tab is sent once, before its first statement runs", async () => {
    // Arrange
    const tabId = useEditor.getState().openTab(SESSION, { text: "SELECT 1", namespace: shop });

    // Act
    await useEditor.getState().run(tabId, cursor, "statement");
    await useEditor.getState().run(tabId, cursor, "statement");

    // Assert
    expect(tabNamespaceSet).toHaveBeenCalledTimes(1);
    expect(tabNamespaceSet.mock.invocationCallOrder[0]).toBeLessThan(
      queryExecute.mock.invocationCallOrder[0] ?? 0,
    );
    expect(tab(tabId).namespaceApplied).toBe(true);
  });

  it("that can no longer be used stops the run with a notice", async () => {
    // Arrange
    const tabId = useEditor.getState().openTab(SESSION, { text: "SELECT 1", namespace: shop });
    tabNamespaceSet.mockRejectedValueOnce({ code: "connect", message: "Unknown database 'shop'" });

    // Act
    await useEditor.getState().run(tabId, cursor, "statement");

    // Assert
    expect(queryExecute).not.toHaveBeenCalled();
    expect(tab(tabId).notice?.message).toBe("Can't use shop: Unknown database 'shop'");
  });

  it("follows a USE statement the tab ran", async () => {
    // Arrange
    const tabId = useEditor.getState().openTab(SESSION, { text: "USE audit" });
    queryExecute.mockResolvedValueOnce(result("session"));
    tabNamespace.mockResolvedValueOnce(audit);

    // Act
    await useEditor.getState().run(tabId, cursor, "statement");

    // Assert
    expect(tabNamespace).toHaveBeenCalledWith(SESSION, tabId);
    expect(tab(tabId)).toMatchObject({ namespace: audit, namespaceApplied: true });
  });

  it("is not asked for after ordinary statements or on connections that cannot switch", async () => {
    // Arrange
    const plain = useEditor.getState().openTab(SESSION, { text: "SELECT 1" });
    openSession(false);
    const sqlite = useEditor.getState().openTab(SESSION, { text: "PRAGMA x" });
    queryExecute.mockResolvedValueOnce(result("read")).mockResolvedValueOnce(result("session"));

    // Act
    await useEditor.getState().run(plain, cursor, "statement");
    await useEditor.getState().run(sqlite, cursor, "statement");

    // Assert
    expect(tabNamespace).not.toHaveBeenCalled();
  });

  it("is forgotten when the tab moves to another connection", async () => {
    // Arrange
    const tabId = useEditor.getState().openTab(SESSION, { namespace: shop });
    tabClose.mockResolvedValue();

    // Act
    await useEditor.getState().moveTab(tabId, "s2");

    // Assert
    expect(tab(tabId)).toMatchObject({ sessionId: "s2", namespace: null, namespaceApplied: true });
  });
});
