import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { sessionFor, sqliteProfile } from "../../test/fixtures";
import { useEdits } from "../edit/editStore";
import { useWorkspace, workspaceOf } from "../workspace/workspaceStore";
import { ConnectionsBar } from "./ConnectionsBar";
import { useSessions } from "./sessionsStore";

const prod = { ...sqliteProfile({ readOnly: true }), id: "prod", name: "Prod" };
const local = { ...sqliteProfile(), id: "local", name: "Local" };
const profiles = [local, prod];

function openBoth() {
  useSessions.setState({
    sessions: { prod: sessionFor(prod, "s-prod"), local: sessionFor(local, "s-local") },
    activeConnectionId: "prod",
  });
}

afterEach(() => {
  useSessions.setState({ sessions: {}, activeConnectionId: null });
  useWorkspace.setState({ workspaces: {} });
  useEdits.setState({ pending: {} });
});

describe("ConnectionsBar", () => {
  it("stays hidden with fewer than two open connections", () => {
    useSessions.setState({ sessions: { prod: sessionFor(prod) }, activeConnectionId: "prod" });
    render(<ConnectionsBar profiles={profiles} />);
    expect(screen.queryByRole("navigation", { name: "Open connections" })).toBeNull();
  });

  it("shows a chip per connection in opening order, marking the active and read-only ones", () => {
    openBoth();
    render(<ConnectionsBar profiles={profiles} />);

    const chips = within(screen.getByRole("navigation", { name: "Open connections" })).getAllByRole(
      "button",
    );
    expect(chips).toHaveLength(2);
    expect(chips[0]).toHaveTextContent(/Prod.*read-only/);
    expect(chips[1]).toHaveTextContent("Local");
    expect(chips[1]).not.toHaveTextContent("read-only");
    expect(chips[0]).toHaveAttribute("aria-pressed", "true");
  });

  it("switches connection and finds each one's tabs as they were left", async () => {
    openBoth();
    useWorkspace.getState().openEditor("s-prod", "p1");
    useWorkspace.getState().openEditor("s-prod", "p2");
    useWorkspace.getState().activate("s-prod", "p1");
    useWorkspace.getState().openEditor("s-local", "l1");
    render(<ConnectionsBar profiles={profiles} />);

    await userEvent.click(screen.getByRole("button", { name: /Local/ }));
    expect(useSessions.getState().activeConnectionId).toBe("local");
    await userEvent.click(screen.getByRole("button", { name: /Prod/ }));

    expect(useSessions.getState().activeConnectionId).toBe("prod");
    expect(workspaceOf(useWorkspace.getState(), "s-prod").active).toBe("p1");
    expect(workspaceOf(useWorkspace.getState(), "s-local").active).toBe("l1");
  });

  it("keeps a connection with unapplied edits open when closed from its chip", async () => {
    openBoth();
    useEdits.setState({ pending: { view: { sessionId: "s-local", count: 2 } } });
    render(<ConnectionsBar profiles={profiles} />);

    fireEvent.contextMenu(screen.getByRole("button", { name: /Local/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Close connection" }));

    expect(useSessions.getState().sessions.local).toBeDefined();
  });
});
