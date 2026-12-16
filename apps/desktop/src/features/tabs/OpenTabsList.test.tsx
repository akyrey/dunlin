import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { OpenTabsList, type OpenTabRow } from "./OpenTabsList";

const prod = { id: "prod", label: "Prod", color: "#ef4444" };
const local = { id: "local", label: "Local" };
const rows: OpenTabRow[] = [
  { id: "1", title: "Query 1", marker: "query", group: prod, dirty: true },
  { id: "2", title: "orders", marker: "data", detail: "shop.orders", group: local },
  { id: "3", title: "users", marker: "table", detail: "public.users", group: prod },
];

function show(overrides: Partial<Parameters<typeof OpenTabsList>[0]> = {}) {
  const props = { onPick: vi.fn(), onClose: vi.fn(), onDismiss: vi.fn(), ...overrides };
  render(<OpenTabsList rows={rows} activeId="1" {...props} />);
  return props;
}

const options = () => screen.getAllByRole("option").map((o) => o.textContent);

describe("OpenTabsList", () => {
  it("lists rows under their group headings, focusing the search", () => {
    show();

    expect(screen.getByRole("searchbox", { name: "Find a tab" })).toHaveFocus();
    const list = screen.getByRole("listbox", { name: "Tabs" });
    expect(
      within(list)
        .getAllByRole("presentation")
        .map((h) => h.textContent),
    ).toEqual(["Prod", "Local"]);
    expect(options()).toEqual([
      expect.stringContaining("Query 1"),
      expect.stringContaining("users"),
      expect.stringContaining("orders"),
    ]);
    expect(screen.getByLabelText("unsaved")).toBeInTheDocument();
  });

  it("searches titles, details and group names", async () => {
    show();

    await userEvent.type(screen.getByRole("searchbox"), "shop");
    expect(options()).toEqual([expect.stringContaining("orders")]);
    await userEvent.clear(screen.getByRole("searchbox"));
    await userEvent.type(screen.getByRole("searchbox"), "prod");
    expect(options()).toHaveLength(2);
    await userEvent.type(screen.getByRole("searchbox"), "zzz");
    expect(screen.getByText("No tab matches")).toBeInTheDocument();
  });

  it("picks with the arrow keys and Enter, and dismisses with Escape", async () => {
    const { onPick, onDismiss } = show();

    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(onPick).toHaveBeenCalledWith("3");
    await userEvent.keyboard("{Escape}");
    expect(onDismiss).toHaveBeenCalled();
  });

  it("closes a row and dismisses on an outside click", async () => {
    const { onClose, onDismiss } = show();

    await userEvent.click(screen.getByRole("button", { name: "Close orders" }));
    expect(onClose).toHaveBeenCalledWith("2");
    await userEvent.click(document.body);
    expect(onDismiss).toHaveBeenCalled();
  });
});
