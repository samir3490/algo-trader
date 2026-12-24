import type { OHLC } from "@/types";

/** India has no DST, so the IST calendar date is a fixed UTC+05:30 shift. */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function sessionDateKey(date: Date | string): string {
  const parsed = date instanceof Date ? date : new Date(date);
  const ms = parsed.getTime();
  if (Number.isNaN(ms)) return String(date);
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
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
