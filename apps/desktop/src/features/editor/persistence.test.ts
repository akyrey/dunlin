import { useWorkspace } from "../workspace/workspaceStore";
import { useEditor } from "./editorStore";
import { loadTabs, persistTabs, saveTabs, snapshot } from "./persistence";

beforeEach(() => {
  useEditor.setState({ tabs: {} });
  useWorkspace.setState({ workspaces: {} });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("tab persistence", () => {
  it("round-trips saved tabs and ignores unreadable entries", () => {
    saveTabs("c1", [{ title: "a", text: "SELECT 1", rowLimit: 100 }]);
    localStorage.setItem("dunlin.tabs.c2", "not json");
    localStorage.setItem(
      "dunlin.tabs.c3",
      JSON.stringify([{ title: 1 }, { title: "ok", text: "", rowLimit: 5 }]),
    );

    expect(loadTabs("c1")).toEqual([{ title: "a", text: "SELECT 1", rowLimit: 100 }]);
    expect(loadTabs("c2")).toEqual([]);
    expect(loadTabs("c3")).toEqual([{ title: "ok", text: "", rowLimit: 5 }]);
    expect(loadTabs("missing")).toEqual([]);
  });

  it("snapshots tabs in tab-strip order, and an empty list for a session without tabs", () => {
    const a = useEditor.getState().openTab("s1", { title: "a" });
    useEditor.getState().openTab("s1", { title: "b" });
    useWorkspace.getState().move("s1", a, 9);

    const saved = snapshot(useEditor.getState().tabs, [
      { sessionId: "s1", connectionId: "c1" },
      { sessionId: "s2", connectionId: "c2" },
    ]);

    expect(saved.get("c1")?.map((t) => t.title)).toEqual(["b", "a"]);
    expect(saved.get("c2")).toEqual([]);
  });

  it("keeps a pinned tab pinned, and only a real true pins", () => {
    const a = useEditor.getState().openTab("s1", { title: "a" });
    useEditor.getState().setPinned(a, true);
    saveTabs(
      "c1",
      snapshot(useEditor.getState().tabs, [{ sessionId: "s1", connectionId: "c1" }]).get("c1") ??
        [],
    );
    localStorage.setItem(
      "dunlin.tabs.c5",
      JSON.stringify([{ title: "odd", text: "", rowLimit: 5, pinned: "yes" }]),
    );

    expect(loadTabs("c1")[0]?.pinned).toBe(true);
    expect(loadTabs("c5")).toEqual([{ title: "odd", text: "", rowLimit: 5 }]);
  });

  it("saves shortly after a change and stops when asked", () => {
    vi.useFakeTimers();
    const stop = persistTabs(() => [{ sessionId: "s1", connectionId: "c1" }]);

    const tabId = useEditor.getState().openTab("s1");
    useEditor.getState().setText(tabId, "SELECT 42");
    vi.advanceTimersByTime(500);
    expect(loadTabs("c1")).toEqual([
      { title: "Query 1", text: "SELECT 42", rowLimit: 1000, savedQueryId: null, namespace: null },
    ]);

    stop();
    useEditor.getState().setText(tabId, "changed");
    vi.advanceTimersByTime(500);
    expect(loadTabs("c1")[0]?.text).toBe("SELECT 42");
  });

  it("keeps a tab's database and drops one that is not a database reference", () => {
    const shop = { catalog: null, schema: "shop" };
    const tabId = useEditor.getState().openTab("s1", { namespace: shop });
    localStorage.setItem(
      "dunlin.tabs.c4",
      JSON.stringify([{ title: "bad", text: "", rowLimit: 5, namespace: { schema: 3 } }]),
    );

    const saved = snapshot(useEditor.getState().tabs, [{ sessionId: "s1", connectionId: "c1" }]);
    saveTabs("c1", saved.get("c1") ?? []);

    expect(useEditor.getState().tabs[tabId]?.namespaceApplied).toBe(false);
    expect(loadTabs("c1")[0]?.namespace).toEqual(shop);
    expect(loadTabs("c4")).toEqual([{ title: "bad", text: "", rowLimit: 5, namespace: null }]);
  });
});
