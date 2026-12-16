import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { sessionFor, sqliteProfile } from "../../test/fixtures";
import { useConnections } from "../connections/connectionsStore";
import { useSessions } from "../sessions/sessionsStore";
import { useWorkspace, workspaceOf } from "../workspace/workspaceStore";
import { OpenTabsButton } from "./OpenTabsButton";
import { useOpenTabs } from "./openTabsStore";

const prod = { ...sqliteProfile(), id: "prod", name: "Prod" };
const local = { ...sqliteProfile(), id: "local", name: "Local" };
const orders = { namespace: { catalog: null, schema: "main" }, name: "orders" };

beforeEach(() => {
  useConnections.setState({ profiles: [prod, local] });
  useSessions.setState({
    sessions: { prod: sessionFor(prod, "s-prod"), local: sessionFor(local, "s-local") },
    activeConnectionId: "prod",
  });
  useWorkspace.setState({ workspaces: {} });
  useWorkspace.getState().openTable("s-prod", { ...orders, name: "users" });
  useWorkspace.getState().openData("s-local", orders);
  useWorkspace.getState().openTable("s-local", orders);
  useOpenTabs.setState({ showing: false, closeRequest: null });
});

describe("OpenTabsButton", () => {
  it("counts every open tab and switches to one of another connection", async () => {
    render(<OpenTabsButton sessionId="s-prod" />);

    await userEvent.click(screen.getByRole("button", { name: "Open tabs: 3" }));
    const list = screen.getByRole("dialog", { name: "Open tabs" });
    const data = within(list)
      .getAllByRole("option")
      .find((o) => o.textContent.startsWith("data"));
    if (!data) throw new Error("no data row");
    await userEvent.click(within(data).getAllByRole("button")[0] as HTMLElement);

    expect(useSessions.getState().activeConnectionId).toBe("local");
    expect(workspaceOf(useWorkspace.getState(), "s-local").active).toMatch(/orders/);
    expect(useOpenTabs.getState().showing).toBe(false);
  });

  it("hands a close to the tab's own workspace", async () => {
    useOpenTabs.setState({ showing: true });
    render(<OpenTabsButton sessionId="s-prod" />);

    const list = screen.getByRole("dialog", { name: "Open tabs" });
    await userEvent.click(
      within(list).getAllByRole("button", { name: "Close orders" })[0] as HTMLElement,
    );

    expect(useSessions.getState().activeConnectionId).toBe("local");
    expect(useOpenTabs.getState().closeRequest?.sessionId).toBe("s-local");
  });
});
