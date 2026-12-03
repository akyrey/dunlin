import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { TabStrip } from "./TabStrip";
import type { View } from "./workspaceStore";

const views: View[] = [
  { kind: "editor", key: "editor:a" },
  { kind: "editor", key: "editor:b" },
] as View[];

const tabs = {
  "editor:a": { title: "Alpha" },
  "editor:b": { title: "Beta" },
} as unknown as Parameters<typeof TabStrip>[0]["tabs"];

function setup() {
  const onClose = vi.fn();
  render(
    <TabStrip
      sessionId="s1"
      views={views}
      active="editor:a"
      tabs={tabs}
      color={null}
      onClose={onClose}
    />,
  );
  return onClose;
}

describe("TabStrip middle click", () => {
  it("closes the tab that was middle-clicked", () => {
    const onClose = setup();

    fireEvent(
      screen.getByRole("tab", { name: "Beta" }),
      new MouseEvent("auxclick", { bubbles: true, button: 1 }),
    );

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith(views[1]);
  });

  it("prevents the default middle-button mousedown behaviour", () => {
    setup();

    const notPrevented = fireEvent.mouseDown(screen.getByRole("tab", { name: "Alpha" }), {
      button: 1,
    });

    expect(notPrevented).toBe(false);
  });

  it("does not close on a left click or a right-button auxclick", async () => {
    const onClose = setup();

    await userEvent.click(screen.getByRole("tab", { name: "Alpha" }));
    fireEvent(
      screen.getByRole("tab", { name: "Alpha" }),
      new MouseEvent("auxclick", { bubbles: true, button: 2 }),
    );

    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not close a tab when its rename field is middle-clicked", async () => {
    const onClose = setup();
    await userEvent.dblClick(screen.getByRole("tab", { name: "Alpha" }));
    const input = screen.getByRole("textbox", { name: "Tab name" });

    const notPrevented = fireEvent.mouseDown(input, { button: 1 });
    fireEvent(input, new MouseEvent("auxclick", { bubbles: true, button: 1 }));

    expect(notPrevented).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });
});
