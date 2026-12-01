import type { PaperHolding, PaperTradingState } from "@/lib/firebase";
import type { PaperPosition } from "@/lib/portfolio/types";
import type {
  AdjustableBasis,
  AdjustmentResult,
  CorporateActionEvent,
} from "@/lib/corporate-actions/types";

function roundPrice(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function roundQty(n: number): number {
  return Math.max(0, Math.round(n));
}

/** Apply share-multiplier CA to a single basis row. */
export function adjustBasisForRatio<T extends AdjustableBasis>(
  row: T,
  ratio: number
): AdjustmentResult<T> {
  if (!(ratio > 1) || !Number.isFinite(ratio)) {
    return { adjusted: row, ratio, changed: false };
  }
  const qty = roundQty(row.qty * ratio);
  const avgPrice = roundPrice(row.avgPrice / ratio);
  const entryPrice =
    row.entryPrice != null && row.entryPrice > 0
      ? roundPrice(row.entryPrice / ratio)
      : row.entryPrice;
  const peakPrice =
    row.peakPrice != null && row.peakPrice > 0
      ? roundPrice(row.peakPrice / ratio)
      : row.peakPrice;
  const ltp =
    row.ltp != null && row.ltp > 0 ? roundPrice(row.ltp / ratio) : row.ltp;

  const adjusted = {
    ...row,
    qty,
    avgPrice,
    ...(entryPrice != null ? { entryPrice } : {}),
    ...(peakPrice != null ? { peakPrice } : {}),
    ...(ltp != null ? { ltp } : {}),
  } as T;

  const changed =
    adjusted.qty !== row.qty ||
    adjusted.avgPrice !== row.avgPrice ||
    adjusted.entryPrice !== row.entryPrice ||
    adjusted.peakPrice !== row.peakPrice;

  return { adjusted, ratio, changed };
}

export function adjustHoldingForRatio(
  holding: PaperHolding,
  ratio: number
): PaperHolding {
  const { adjusted } = adjustBasisForRatio(
    {
      symbol: holding.symbol,
      exchange: holding.exchange,
      qty: holding.qty,
      avgPrice: holding.avgPrice,
      ltp: holding.ltp,
    },
    ratio
  );
  return {
    ...holding,
    qty: adjusted.qty,
    avgPrice: adjusted.avgPrice,
    // Keep current market LTP (already post-CA); only shrink cost basis / qty.
    ltp: holding.ltp,
  };
}

export function adjustPositionForRatio(
  position: PaperPosition,
  ratio: number
): PaperPosition {
  const { adjusted } = adjustBasisForRatio(
    {
      symbol: position.symbol,
      exchange: position.exchange,
      qty: position.quantity,
      avgPrice: position.entryPrice,
      entryPrice: position.entryPrice,
      peakPrice: position.peakPrice,
      ltp: position.ltp,
    },
    ratio
  );
  return {
    ...position,
    quantity: adjusted.qty,
    entryPrice: adjusted.entryPrice ?? adjusted.avgPrice,
    peakPrice: adjusted.peakPrice ?? adjusted.entryPrice ?? adjusted.avgPrice,
    // LTP is already the live post-CA quote.
    ltp: position.ltp,
  };
}

/** Divide stored live trail peaks by ratio after a CA. */
export function adjustPeakMapForRatio(
  peaks: Record<string, number>,
  symbol: string,
  ratio: number
): { peaks: Record<string, number>; changed: boolean } {
  const key = symbol.trim().toUpperCase();
  const prev = peaks[key];
  if (!(prev > 0) || !(ratio > 1)) {
    return { peaks, changed: false };
  }
  const next = roundPrice(prev / ratio);
  if (next === prev) return { peaks, changed: false };
  return { peaks: { ...peaks, [key]: next }, changed: true };
}

export function applyCorporateActionsToPaperState(
  state: PaperTradingState,
  events: CorporateActionEvent[]
): {
  state: PaperTradingState;
  applied: CorporateActionEvent[];
} {
  if (!events.length) return { state, applied: [] };

  const bySym = new Map<string, CorporateActionEvent>();
  for (const e of events) {
    const sym = e.symbol.trim().toUpperCase();
    const prev = bySym.get(sym);
    // Prefer larger ratio if duplicates; calendar/broker over gap when equal.
    if (!prev || e.ratio >= prev.ratio) bySym.set(sym, e);
  }

  let holdings = [...(state.holdings ?? [])];
  let positions = [...(state.positions ?? [])];
  const applied: CorporateActionEvent[] = [];

  for (const [sym, event] of bySym) {
    let touched = false;
    holdings = holdings.map((h) => {
      if (h.symbol.trim().toUpperCase() !== sym) return h;
      if ((h.qty ?? 0) <= 0) return h;
      touched = true;
      return adjustHoldingForRatio(h, event.ratio);
    });
    positions = positions.map((p) => {
      if (p.symbol.trim().toUpperCase() !== sym) return p;
      if (p.state === "CLOSED" || p.state === "CANCELLED") return p;
      if ((p.quantity ?? 0) <= 0) return p;
      touched = true;
      return adjustPositionForRatio(p, event.ratio);
    });
    if (touched) {
      applied.push({ ...event, appliedPaper: true });
    }
  }

  if (!applied.length) return { state, applied: [] };

  return {
    state: {
      ...state,
      holdings,
      positions,
    },
    applied,
  };
}
