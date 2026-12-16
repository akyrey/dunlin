import { EMPTY_LAYOUT } from "@roost/grid";

import { layoutKey, loadLayout, saveLayout } from "./layoutMemory";

const orders = { namespace: { catalog: null, schema: "public" }, name: "orders" };

beforeEach(() => {
  localStorage.clear();
});

describe("layout memory", () => {
  it("keys a layout by connection, schema and table", () => {
    expect(layoutKey("c1", orders)).toBe("dunlin.layout.c1.public.orders");
    expect(layoutKey("c1", { namespace: { catalog: "shop", schema: null }, name: "t" })).toBe(
      "dunlin.layout.c1.shop.t",
    );
  });

  it("reads back what was saved", () => {
    const layout = { widths: { id: 80 }, order: ["name", "id"], hidden: ["note"], frozen: "id" };
    saveLayout("k", layout);
    expect(loadLayout("k", ["id", "name", "note"])).toEqual(layout);
  });

  it("drops columns that no longer exist", () => {
    saveLayout("k", {
      widths: { gone: 90, id: 80 },
      order: ["gone", "id"],
      hidden: ["gone"],
      frozen: "gone",
    });
    expect(loadLayout("k", ["id", "name"])).toEqual({
      widths: { id: 80 },
      order: ["id"],
      hidden: [],
      frozen: null,
    });
  });

  it("starts empty when nothing is saved or the entry is not a layout", () => {
    expect(loadLayout("missing", ["id"])).toEqual(EMPTY_LAYOUT);
    localStorage.setItem("bad", "{not json");
    expect(loadLayout("bad", ["id"])).toEqual(EMPTY_LAYOUT);
    localStorage.setItem(
      "odd",
      JSON.stringify({ widths: { id: "wide" }, order: [1], hidden: "id", frozen: 3 }),
    );
    expect(loadLayout("odd", ["id"])).toEqual(EMPTY_LAYOUT);
  });
});
