import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { Value } from "../../ipc";
import type { GridColumn } from "./DataGrid";
import { ResultView } from "./ResultView";

const columns: GridColumn[] = [
  { name: "id", typeName: "INTEGER", category: "integer" },
  { name: "name", typeName: "TEXT", category: "text" },
  { name: "note", typeName: "TEXT", category: "text" },
];
const rows: Value[][] = [
  [
    { t: "int", v: "1" },
    { t: "text", v: "Ada" },
    { t: "text", v: "first" },
  ],
];

const view = (layoutKey?: string) => (
  <ResultView
    columns={columns}
    rows={rows}
    loadFull={null}
    noFullReason="none"
    layoutKey={layoutKey}
  />
);

const headers = () => screen.getAllByRole("columnheader").map((h) => h.textContent);

async function hide(name: string) {
  await userEvent.click(screen.getByRole("button", { name: "Columns" }));
  const picker = screen.getByRole("dialog", { name: "Columns" });
  await userEvent.click(within(picker).getByRole("checkbox", { name: new RegExp(name) }));
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ResultView column layout", () => {
  it("hides a column from the picker and keeps a table's layout for its next visit", async () => {
    const first = render(view("dunlin.layout.c1.main.people"));
    await hide("note");
    expect(headers().join(" ")).not.toMatch(/note/);
    first.unmount();

    render(view("dunlin.layout.c1.main.people"));
    expect(headers().join(" ")).not.toMatch(/note/);
    await userEvent.click(screen.getByRole("button", { name: "Reset layout" }));
    expect(headers().join(" ")).toMatch(/note/);
  });

  it("forgets the layout of a result without a key", async () => {
    const first = render(view());
    await hide("note");
    first.unmount();

    render(view());
    expect(headers().join(" ")).toMatch(/note/);
    expect(screen.queryByRole("button", { name: "Reset layout" })).toBeNull();
  });
});
