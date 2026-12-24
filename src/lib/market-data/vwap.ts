import type { OHLC } from "@/types";

const IST = "Asia/Kolkata";

export function sessionDateKey(date: Date | string): string {
  const parsed = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(parsed.getTime())) return String(date);
  return parsed.toLocaleDateString("en-CA", { timeZone: IST });
}

/**
 * Session VWAP for the last bar's IST date.
 * Cumulative typical-price × volume, reset at each session. Returns null when the session has no volume.
 */
export function sessionVwap(bars: OHLC[]): number | null {
  if (bars.length === 0) return null;
  const last = bars[bars.length - 1]!;
  const session = sessionDateKey(last.date);
  let cumTpV = 0;
  let cumV = 0;
  for (const bar of bars) {
    if (sessionDateKey(bar.date) !== session) continue;
    const volume = Number(bar.volume);
    if (!(volume > 0)) continue;
    const typical = (bar.high + bar.low + bar.close) / 3;
    cumTpV += typical * volume;
    cumV += volume;
  }
  if (!(cumV > 0)) return null;
  return cumTpV / cumV;
}
