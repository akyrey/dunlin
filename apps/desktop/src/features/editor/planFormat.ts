/** Number formats shared by the plan view and the plan comparison. */
export function formatNumber(value: number): string {
  return value >= 1000 ? Math.round(value).toLocaleString() : String(Math.round(value * 100) / 100);
}

export function formatMs(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${formatNumber(value)} ms`;
}
