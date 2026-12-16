import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { sessionFor, sqliteProfile } from "../../test/fixtures";
import { UnlockWritesDialog } from "./UnlockWritesDialog";
import { useSessions } from "./sessionsStore";

const profile = { ...sqliteProfile({ readOnly: true }), name: "Production" };
const locked = sessionFor(profile);

beforeEach(() => {
  useSessions.setState({
    sessions: { [profile.id]: locked },
    activeConnectionId: profile.id,
    unlocking: profile.id,
  });
});

afterEach(() => {
  clearMocks();
  useSessions.setState({ sessions: {}, unlocking: null });
});

describe("UnlockWritesDialog", () => {
  it("names the connection and unlocks it once confirmed", async () => {
    const calls: unknown[] = [];
    mockIPC((cmd, args) => {
      calls.push({ cmd, args });
      return cmd === "session_writes_set" ? { ...locked, readOnly: false } : null;
    });
    render(<UnlockWritesDialog profiles={[profile]} />);

    expect(
      screen.getByRole("dialog", { name: "Unlock writes on Production?" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Unlock writes" }));

    expect(calls).toEqual([
      { cmd: "session_writes_set", args: { args: { sessionId: "s1", unlocked: true } } },
    ]);
    await vi.waitFor(() => {
      expect(useSessions.getState().sessions[profile.id]?.readOnly).toBe(false);
    });
    expect(useSessions.getState().unlocking).toBeNull();
  });

  it("changes nothing when cancelled", async () => {
    const calls: string[] = [];
    mockIPC((cmd) => {
      calls.push(cmd);
      return null;
    });
    render(<UnlockWritesDialog profiles={[profile]} />);

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(calls).toEqual([]);
    expect(useSessions.getState().unlocking).toBeNull();
    expect(useSessions.getState().sessions[profile.id]?.readOnly).toBe(true);
  });
});
