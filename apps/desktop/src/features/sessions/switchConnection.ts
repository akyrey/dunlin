import { connectionAtDigit, openOrder, stepConnection } from "./order";
import { useSessions } from "./sessionsStore";

/** ⌘1–⌘9 focus an open connection; ⌃⌘→ and ⌃⌘← step through them, wrapping (task 11.27). */
export function switchConnection(
  shortcut: "focus-connection" | "next-connection" | "previous-connection",
  key: string,
): void {
  const { sessions, activeConnectionId, activate } = useSessions.getState();
  const order = openOrder(sessions);
  const target =
    shortcut === "focus-connection"
      ? connectionAtDigit(order, key)
      : stepConnection(order, activeConnectionId, shortcut === "next-connection" ? 1 : -1);
  if (target) activate(target);
}
