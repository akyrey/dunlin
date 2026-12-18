/** Moving between open connections (tasks 11.26, 11.27). Pure. */

/** Open connection ids in the order they were opened: `sessions` is keyed by connection id
 * and a new session is always added last. */
export function openOrder(sessions: Readonly<Record<string, unknown>>): string[] {
  return Object.keys(sessions);
}

/** The connection `step` places after `active`, wrapping at either end. */
export function stepConnection(
  order: readonly string[],
  active: string | null,
  step: 1 | -1,
): string | null {
  if (order.length === 0) return null;
  const at = active ? order.indexOf(active) : -1;
  if (at === -1) return order[step === 1 ? 0 : order.length - 1] ?? null;
  return order[(at + step + order.length) % order.length] ?? null;
}

/** The connection a ⌘1–⌘9 key focuses, or null past the end. */
export function connectionAtDigit(order: readonly string[], key: string): string | null {
  const digit = Number(key);
  if (!Number.isInteger(digit) || digit < 1 || digit > 9) return null;
  return order[digit - 1] ?? null;
}

/** The connection to show when `closing` goes: the one after it, or the one before it at
 * the end, like closing a tab. Null when it was the last open connection. */
export function neighbourOf(order: readonly string[], closing: string): string | null {
  const at = order.indexOf(closing);
  if (at === -1) return null;
  return order[at + 1] ?? order[at - 1] ?? null;
}
