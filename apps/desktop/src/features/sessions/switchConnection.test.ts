import { sessionFor, sqliteProfile } from "../../test/fixtures";
import { useSessions } from "./sessionsStore";
import { switchConnection } from "./switchConnection";

const session = (id: string) => sessionFor({ ...sqliteProfile(), id }, `s-${id}`);

beforeEach(() => {
  useSessions.setState({
    sessions: { a: session("a"), b: session("b"), c: session("c") },
    activeConnectionId: "a",
  });
});

describe("switchConnection", () => {
  it("focuses the nth open connection and ignores digits past the end", () => {
    switchConnection("focus-connection", "3");
    expect(useSessions.getState().activeConnectionId).toBe("c");
    switchConnection("focus-connection", "7");
    expect(useSessions.getState().activeConnectionId).toBe("c");
  });

  it("steps through the open connections in order, wrapping", () => {
    switchConnection("previous-connection", "ArrowLeft");
    expect(useSessions.getState().activeConnectionId).toBe("c");
    switchConnection("next-connection", "ArrowRight");
    switchConnection("next-connection", "ArrowRight");
    expect(useSessions.getState().activeConnectionId).toBe("b");
  });
});
