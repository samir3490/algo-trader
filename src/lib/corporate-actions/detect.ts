import {
  CA_GAP_GUARD_PERCENT,
  CA_RATIO_TOLERANCE,
  type CorporateActionEvent,
  type CorporateActionType,
} from "@/lib/corporate-actions/types";

/** Common NSE share multipliers (2 = 2:1 split or 1:1 bonus). */
const CANDIDATE_RATIOS = [2, 3, 4, 5, 8, 10, 1.5, 1.25, 1.333333];

export function dayChangePercent(previousClose: number, ltp: number): number {
  if (!(previousClose > 0) || !(ltp > 0)) return 0;
  return ((ltp - previousClose) / previousClose) * 100;
}

export function isSuspiciousCaGap(
  previousClose: number,
  ltp: number,
  thresholdPercent = CA_GAP_GUARD_PERCENT
): boolean {
  return dayChangePercent(previousClose, ltp) <= -thresholdPercent;
}

/**
 * Infer integer/near-integer share multiplier from a price collapse
 * (e.g. previousClose 1500 → ltp 750 ⇒ ratio 2).
 */
export function inferRatioFromPriceGap(
  previousClose: number,
  ltp: number,
  tolerance = CA_RATIO_TOLERANCE
): number | null {
  if (!(previousClose > 0) || !(ltp > 0)) return null;
  if (!isSuspiciousCaGap(previousClose, ltp)) return null;
  const raw = previousClose / ltp;
  let best: number | null = null;
  let bestErr = Infinity;
  for (const r of CANDIDATE_RATIOS) {
    const err = Math.abs(raw - r) / r;
    if (err < bestErr) {
      bestErr = err;
      best = r;
    }
  }
  if (best == null || bestErr > tolerance) return null;
  return best;
}

/**
 * Infer ratio by comparing stored (pre) qty/avg to broker (post) qty/avg.
 * Broker already adjusted after split/bonus.
 */
export function inferRatioFromBrokerVsStored(input: {
  storedQty: number;
  storedAvg: number;
  brokerQty: number;
  brokerAvg: number;
  tolerance?: number;
}): number | null {
  const tol = input.tolerance ?? CA_RATIO_TOLERANCE;
  const { storedQty, storedAvg, brokerQty, brokerAvg } = input;
  if (
    !(storedQty > 0) ||
    !(storedAvg > 0) ||
    !(brokerQty > 0) ||
    !(brokerAvg > 0)
  ) {
    return null;
  }

  const qtyRatio = brokerQty / storedQty;
  const priceRatio = storedAvg / brokerAvg;
  // Both should move ~same factor after a clean CA.
  if (Math.abs(qtyRatio - priceRatio) / Math.max(qtyRatio, priceRatio) > tol * 2) {
    return null;
  }

  let best: number | null = null;
  let bestErr = Infinity;
  for (const r of CANDIDATE_RATIOS) {
    const err =
      (Math.abs(qtyRatio - r) / r + Math.abs(priceRatio - r) / r) / 2;
    if (err < bestErr) {
      bestErr = err;
      best = r;
    }
  }
  if (best == null || bestErr > tol) return null;
  // Only treat as CA when shares increased (bonus/split), not a partial sell.
  if (best < 1.2) return null;
  return best;
}

export function buildGapAction(input: {
  symbol: string;
  exchange?: string;
  previousClose: number;
  ltp: number;
  now?: Date;
  type?: CorporateActionType;
}): CorporateActionEvent | null {
  const ratio = inferRatioFromPriceGap(input.previousClose, input.ltp);
  if (!ratio) return null;
  const now = input.now ?? new Date();
  const effectiveDateIST = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return {
    symbol: input.symbol.trim().toUpperCase(),
    exchange: (input.exchange || "NSE").trim().toUpperCase(),
    type: input.type ?? (ratio === 2 ? "bonus" : "split"),
    ratio,
    effectiveDateIST,
    source: "price_gap",
    detectedAt: now.toISOString(),
    note: `Inferred ×${ratio} from gap (prev ₹${input.previousClose.toFixed(2)} → LTP ₹${input.ltp.toFixed(2)})`,
  };
}

export function buildBrokerAction(input: {
  symbol: string;
  exchange?: string;
  storedQty: number;
  storedAvg: number;
  brokerQty: number;
  brokerAvg: number;
  now?: Date;
}): CorporateActionEvent | null {
  const ratio = inferRatioFromBrokerVsStored(input);
  if (!ratio) return null;
  const now = input.now ?? new Date();
  const effectiveDateIST = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return {
    symbol: input.symbol.trim().toUpperCase(),
    exchange: (input.exchange || "NSE").trim().toUpperCase(),
    type: ratio === 2 ? "bonus" : "split",
    ratio,
    effectiveDateIST,
    source: "broker",
    detectedAt: now.toISOString(),
    note: `Broker vs stored ×${ratio} (qty ${input.storedQty}→${input.brokerQty}, avg ₹${input.storedAvg.toFixed(2)}→₹${input.brokerAvg.toFixed(2)})`,
  };
}
