import { tableKey } from "../workspace/workspaceStore";
import { usePins } from "./pinsStore";

const main = { catalog: null, schema: "main" };
const other = { catalog: null, schema: "other" };

beforeEach(() => {
  localStorage.clear();
  usePins.setState({ pins: {} });
});

describe("pins", () => {
  it("pins and unpins a table, kept per connection in localStorage", () => {
    usePins.getState().toggle("c1", { namespace: main, name: "orders" });

    expect(JSON.parse(localStorage.getItem("dunlin.pins.c1") ?? "[]")).toEqual([
      tableKey({ namespace: main, name: "orders" }),
    ]);
    expect(usePins.getState().pinsOf("c2")).toEqual([]);

    usePins.getState().toggle("c1", { namespace: main, name: "orders" });
    expect(usePins.getState().pinsOf("c1")).toEqual([]);
  });

  it("reads pins saved before the app started, ignoring unreadable ones", () => {
    localStorage.setItem("dunlin.pins.c1", JSON.stringify(["a", 3, null]));
    localStorage.setItem("dunlin.pins.c2", "{not json");

    expect(usePins.getState().pinsOf("c1")).toEqual(["a"]);
    expect(usePins.getState().pinsOf("c2")).toEqual([]);
  });

  it("drops pins of objects that no longer exist, only in the loaded database", () => {
    usePins.getState().toggle("c1", { namespace: main, name: "orders" });
    usePins.getState().toggle("c1", { namespace: main, name: "gone" });
    usePins.getState().toggle("c1", { namespace: other, name: "elsewhere" });

    usePins.getState().prune("c1", main, ["orders", "customers"]);

    expect(usePins.getState().pinsOf("c1")).toEqual([
      tableKey({ namespace: main, name: "orders" }),
      tableKey({ namespace: other, name: "elsewhere" }),
    ]);
  });
});
