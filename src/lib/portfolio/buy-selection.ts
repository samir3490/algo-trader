import type { AppSettings } from "@/lib/firebase";
import type { PortfolioDecision } from "./types";
import { effectivePaperOrderCap } from "./paper-position-size";

export function effectivePaperMaxOrderValue(
  settings: Pick<AppSettings, "paperMaxOrderValue">
): number {
  return effectivePaperOrderCap(settings);
}

/**
 * Rank BUY candidates: strong sectors first, then sector %, signal count, confidence.
 */
export function compareBuyRank(
  a: Pick<
    PortfolioDecision,
    | "symbol"
    | "buySignalCount"
    | "scanConfidence"
    | "sectorChangePercent"
    | "sectorIsStrong"
  >,
  b: Pick<
    PortfolioDecision,
    | "symbol"
    | "buySignalCount"
    | "scanConfidence"
    | "sectorChangePercent"
    | "sectorIsStrong"
  >
): number {
  const strong =
    (b.sectorIsStrong ? 1 : 0) - (a.sectorIsStrong ? 1 : 0);
  if (strong !== 0) return strong;
  if (a.sectorChangePercent != null || b.sectorChangePercent != null) {
    const sectorPct =
      (b.sectorChangePercent ?? Number.NEGATIVE_INFINITY) -
      (a.sectorChangePercent ?? Number.NEGATIVE_INFINITY);
    if (sectorPct !== 0) return sectorPct;
  }
  const strength = (b.buySignalCount ?? 0) - (a.buySignalCount ?? 0);
  if (strength !== 0) return strength;
  const conf = (b.scanConfidence ?? 0) - (a.scanConfidence ?? 0);
  if (conf !== 0) return conf;
  return a.symbol.localeCompare(b.symbol, "en", { sensitivity: "base" });
}

export function rankBuyDecisionsByStrength(
  decisions: PortfolioDecision[]
): PortfolioDecision[] {
  return [...decisions]
    .filter((d) => d.action === "BUY")
    .sort(compareBuyRank);
}

export function remainingPositionSlots(
  openPositionCount: number,
  maxPositions: number
): number {
  return Math.max(0, maxPositions - openPositionCount);
}

export interface BuyQualityFilterOptions {
  /** Minimum distinct strategy BUY signals on the symbol (default 1). */
  minBuySignalCount?: number;
  /**
   * When true, lagging sectors are skipped.
   * Names with no sector still pass, and rank after strong sectors.
   */
  requireStrongSector?: boolean;
  /** When false and the strong-sector rule is on, no buys pass. */
  sectorBoardReady?: boolean;
}

export interface BuyQualitySkip {
  decision: PortfolioDecision;
  reason: string;
}

/** Drop weak-sector / single-signal buys before ranking fills slots. */
export function filterBuyDecisionsByQuality(
  decisions: PortfolioDecision[],
  options: BuyQualityFilterOptions = {}
): {
  eligible: PortfolioDecision[];
  skipped: BuyQualitySkip[];
} {
  const minSignals = Math.max(1, options.minBuySignalCount ?? 1);
  const requireStrong = options.requireStrongSector === true;
  const sectorBoardReady = options.sectorBoardReady !== false;
  const eligible: PortfolioDecision[] = [];
  const skipped: BuyQualitySkip[] = [];

  for (const d of decisions) {
    if (d.action !== "BUY") continue;
    const signals = d.buySignalCount ?? 1;
    if (signals < minSignals) {
      skipped.push({
        decision: d,
        reason: `Need ${minSignals}+ strategy signals (had ${signals})`,
      });
      continue;
    }
    if (requireStrong && !sectorBoardReady) {
      skipped.push({
        decision: d,
        reason: "Sector data missing — strong-sector buys only",
      });
      continue;
    }
    if (requireStrong && d.sectorIsStrong === false) {
      skipped.push({
        decision: d,
        reason: "Lagging sector — strong-sector buys only",
      });
      continue;
    }
    eligible.push(d);
  }

  return { eligible, skipped };
}

/**
 * Ranked queue capped to available position slots (from settings maxPositions).
 */
export function selectTopBuyDecisionsForScan(
  decisions: PortfolioDecision[],
  options: {
    openPositionCount: number;
    maxPositions: number;
    minBuySignalCount?: number;
    requireStrongSector?: boolean;
    sectorBoardReady?: boolean;
  }
): {
  ranked: PortfolioDecision[];
  toExecute: PortfolioDecision[];
  deferred: PortfolioDecision[];
  skippedQuality: BuyQualitySkip[];
  slotsToFill: number;
} {
  const { eligible, skipped } = filterBuyDecisionsByQuality(decisions, {
    minBuySignalCount: options.minBuySignalCount,
    requireStrongSector: options.requireStrongSector,
    sectorBoardReady: options.sectorBoardReady,
  });
  const ranked = rankBuyDecisionsByStrength(eligible);
  const slotsToFill = remainingPositionSlots(
    options.openPositionCount,
    options.maxPositions
  );
  return {
    ranked,
    slotsToFill,
    toExecute: ranked.slice(0, slotsToFill),
    deferred: ranked.slice(slotsToFill),
    skippedQuality: skipped,
  };
}
