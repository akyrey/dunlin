import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { ServerSession } from "../../ipc";
import { ServerSessionsDialog } from "./ServerSessionsDialog";
import { formatSeconds } from "./format";

const own: ServerSession = {
  id: "41",
  user: "app",
  database: "shop",
  client: "127.0.0.1:50000",
  state: "idle",
  seconds: 3,
  query: "SELECT 1",
  own: true,
};
const other: ServerSession = {
  ...own,
  id: "77",
  user: "report",
  state: "active",
  seconds: 125,
  query: "SELECT pg_sleep(600)",
  own: false,
};

type Call = { cmd: string; args: unknown };

function serve(sessions: ServerSession[], fail?: string): Call[] {
  const calls: Call[] = [];
  mockIPC((cmd, args) => {
    calls.push({ cmd, args });
    if (cmd === "server_sessions") return sessions;
    if (cmd === "server_session_end") {
      if (fail) throw { code: "driver", message: fail };
      return null;
    }
    return null;
  });
  return calls;
}

afterEach(() => {
  clearMocks();
});

describe("ServerSessionsDialog", () => {
  it("lists sessions and marks Dunlin's own, which cannot be ended", async () => {
    serve([own, other]);
    render(<ServerSessionsDialog sessionId="s1" readOnly={false} onClose={() => undefined} />);

    expect(await screen.findByText("SELECT pg_sleep(600)")).toBeInTheDocument();
    expect(screen.getByText("Dunlin")).toBeInTheDocument();
    expect(screen.getByText("2 min")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Terminate session 41" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Terminate session 77" })).toBeEnabled();
  });

  it("cancels another session's query after confirmation and reloads", async () => {
    const calls = serve([own, other]);
    render(<ServerSessionsDialog sessionId="s1" readOnly={false} onClose={() => undefined} />);

    await userEvent.click(
      await screen.findByRole("button", { name: "Cancel query of session 77" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Cancel this query?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel query" }));

    await vi.waitFor(() => {
      expect(calls.filter((c) => c.cmd === "server_sessions")).toHaveLength(2);
    });
    expect(calls.find((c) => c.cmd === "server_session_end")?.args).toEqual({
      args: { sessionId: "s1", serverSessionId: "77", how: "cancel" },
    });
  });

  it("ends nothing when the confirmation is dismissed", async () => {
    const calls = serve([other]);
    render(<ServerSessionsDialog sessionId="s1" readOnly={false} onClose={() => undefined} />);

    await userEvent.click(await screen.findByRole("button", { name: "Terminate session 77" }));
    const dialog = screen.getByRole("dialog", { name: "Terminate this session?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(calls.some((c) => c.cmd === "server_session_end")).toBe(false);
  });

  it("shows why ending a session failed", async () => {
    serve([other], "Session 77 no longer exists");
    render(<ServerSessionsDialog sessionId="s1" readOnly={false} onClose={() => undefined} />);

    await userEvent.click(await screen.findByRole("button", { name: "Terminate session 77" }));
    const dialog = screen.getByRole("dialog", { name: "Terminate this session?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Terminate session" }));

    expect(await screen.findByText("Session 77 no longer exists")).toBeInTheDocument();
  });

  it("only lists on a read-only connection", async () => {
    serve([other]);
    render(<ServerSessionsDialog sessionId="s1" readOnly onClose={() => undefined} />);

    expect(await screen.findByRole("button", { name: "Terminate session 77" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel query of session 77" })).toBeDisabled();
    expect(screen.getByText(/read-only, so sessions can be listed/)).toBeInTheDocument();
  });
});

describe("formatSeconds", () => {
  it("rounds down to the largest unit", () => {
    expect(formatSeconds(null)).toBe("");
    expect(formatSeconds(42)).toBe("42 s");
    expect(formatSeconds(125)).toBe("2 min");
    expect(formatSeconds(7300)).toBe("2 h");
  });
});
