import type { CorporateActionEvent } from "@/lib/corporate-actions/types";

/**
 * Known NSE share-multiplier CAs (bonus / split).
 * Keep dates as IST YYYY-MM-DD (ex / first adjusted trading day).
 * Ratio = post/pre share factor (1:1 bonus → 2).
 */
const KNOWN_ACTIONS: Array<
  Omit<CorporateActionEvent, "detectedAt" | "source" | "appliedPaper" | "appliedLive">
> = [
  {
    symbol: "TECHM",
    exchange: "NSE",
    type: "bonus",
    ratio: 2,
    effectiveDateIST: "2026-11-30",
    note: "1:1 bonus — record 30 Nov 2026, trading from 2 Dec 2026",
  },
];

function todayIST(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Active calendar CAs for symbols we hold (effective today or earlier, within lookback). */
export function calendarActionsForSymbols(
  symbols: Iterable<string>,
  options?: { now?: Date; lookbackDays?: number }
): CorporateActionEvent[] {
  const now = options?.now ?? new Date();
  const today = todayIST(now);
  const lookback = options?.lookbackDays ?? 14;
  const minDate = (() => {
    const d = new Date(`${today}T00:00:00+05:30`);
    d.setDate(d.getDate() - lookback);
    return todayIST(d);
  })();

  const want = new Set(
    [...symbols].map((s) => s.trim().toUpperCase()).filter(Boolean)
  );
  const detectedAt = now.toISOString();
  const out: CorporateActionEvent[] = [];

  for (const row of KNOWN_ACTIONS) {
    const sym = row.symbol.toUpperCase();
    if (want.size > 0 && !want.has(sym)) continue;
    if (row.effectiveDateIST > today) continue;
    if (row.effectiveDateIST < minDate) continue;
    out.push({
      ...row,
      symbol: sym,
      exchange: (row.exchange || "NSE").toUpperCase(),
      source: "calendar",
      detectedAt,
    });
  }
  return out;
}
