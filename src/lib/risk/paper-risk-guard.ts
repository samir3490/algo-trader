import type { AppSettings, PaperHolding, PaperTrade, PaperTradingState } from "@/lib/firebase";
import { normalizePaperTrades } from "@/lib/paper-trades/normalize";
import { executePortfolioDecision } from "@/lib/portfolio/order-engine";
import {
  paperBuyCashRequired,
  effectivePaperOrderCap,
  effectivePaperMinOrderValue,
} from "@/lib/portfolio/paper-position-size";
import {
  ensurePositions,
  getOpenPositions,
} from "@/lib/portfolio/position-manager";
import { mapRiskExitToReason, type PaperPosition } from "@/lib/portfolio/types";
import {
  cashFlowForTrade,
  computeZerodhaCharges,
  type ZerodhaProduct,
} from "@/lib/brokerage/zerodha-charges";
import { CA_GAP_GUARD_PERCENT } from "@/lib/corporate-actions/types";

export type RiskExitReason =
  | "stop_loss"
  | "take_profit"
  | "mis_square_off"
  | "trailing_stop"
  | "max_hold_days"
  | "no_progress";

/** Optional market context — used to avoid false stops on split/bonus gaps. */
export interface RiskExitMarketContext {
  /** Session day change % vs previous close (e.g. Yahoo). */
  dayChangePercent?: number;
  /**
   * When true (default), a ≤ −40% day gap suppresses stop/trail exits
   * until corporate-action adjustment runs.
   */
  caGapGuard?: boolean;
}

export interface RiskExitSignal {
  symbol: string;
  exchange: string;
  reason: RiskExitReason;
  message: string;
  pnlPercent: number;
  qty?: number;
  price?: number;
}

export interface PaperHoldingLike {
  symbol: string;
  exchange: string;
  qty: number;
  avgPrice: number;
  ltp: number;
}

const IST = "Asia/Kolkata";
const MS_PER_DAY = 86_400_000;

export function holdingPnlPercent(avgPrice: number, ltp: number): number {
  if (avgPrice <= 0 || ltp <= 0) return 0;
  return ((ltp - avgPrice) / avgPrice) * 100;
}

export function daysHeldSince(entryTime: string, now = new Date()): number {
  const entryMs = Date.parse(entryTime);
  if (Number.isNaN(entryMs)) return 0;
  return (now.getTime() - entryMs) / MS_PER_DAY;
}

/** Whether current IST time is at or past square-off (HH:mm). */
export function isPastMisSquareOff(squareOffTime: string, now = new Date()): boolean {
  const [hh, mm] = squareOffTime.split(":").map((x) => parseInt(x, 10));
  if (Number.isNaN(hh) || Number.isNaN(mm)) return false;
  const ist = new Date(
    now.toLocaleString("en-US", { timeZone: IST })
  );
  const minutes = ist.getHours() * 60 + ist.getMinutes();
  return minutes >= hh * 60 + mm;
}

/** True when position or default product is MIS intraday. */
export function isMisProduct(
  product: string | undefined,
  settings: Pick<AppSettings, "paperDefaultProduct">
): boolean {
  const p = (product ?? settings.paperDefaultProduct ?? "CNC").toUpperCase();
  return p === "MIS";
}

export function evaluateHoldingRiskExit(
  holding: PaperHoldingLike,
  settings: Pick<
    AppSettings,
    | "stopLossPercent"
    | "takeProfitPercent"
    | "autoStopLoss"
    | "autoTakeProfit"
    | "squareOffTime"
    | "paperDefaultProduct"
  >,
  now = new Date(),
  market?: RiskExitMarketContext
): RiskExitSignal | null {
  const pnlPercent = holdingPnlPercent(holding.avgPrice, holding.ltp);

  if (settings.autoStopLoss && settings.stopLossPercent > 0) {
    if (pnlPercent <= -settings.stopLossPercent) {
      if (shouldSuppressExitForCaGap(market)) {
        return null;
      }
      return {
        symbol: holding.symbol,
        exchange: holding.exchange,
        reason: "stop_loss",
        message: `Stop loss hit (${pnlPercent.toFixed(2)}% ≤ -${settings.stopLossPercent}%)`,
        pnlPercent,
      };
    }
  }

  // No hard take-profit exit — winners use trailing stop (stage 1 ~+2%, stage 2 ~+5%).

  if (
    isMisProduct(settings.paperDefaultProduct, settings) &&
    isPastMisSquareOff(settings.squareOffTime, now)
  ) {
    return {
      symbol: holding.symbol,
      exchange: holding.exchange,
      reason: "mis_square_off",
      message: `MIS square-off (${settings.squareOffTime} IST)`,
      pnlPercent,
    };
  }

  return null;
}

/** True when the day move looks like an unadjusted split/bonus, not a real crash. */
export function shouldSuppressExitForCaGap(
  ctx?: RiskExitMarketContext
): boolean {
  if (ctx?.caGapGuard === false) return false;
  const dayPct = ctx?.dayChangePercent;
  if (dayPct == null || !Number.isFinite(dayPct)) return false;
  return dayPct <= -CA_GAP_GUARD_PERCENT;
}

/** Stop loss — checked first on losses; overrides trailing stop and time exits. */
export function evaluateStopLossExit(
  position: PaperPosition,
  settings: Pick<AppSettings, "stopLossPercent" | "autoStopLoss">,
  market?: RiskExitMarketContext
): RiskExitSignal | null {
  const threshold = settings.stopLossPercent ?? 0;
  if (threshold <= 0 || settings.autoStopLoss === false) return null;

  const pnlPercent = holdingPnlPercent(position.entryPrice, position.ltp);
  if (pnlPercent <= -threshold) {
    if (shouldSuppressExitForCaGap(market)) {
      return null;
    }
    return {
      symbol: position.symbol,
      exchange: position.exchange,
      reason: "stop_loss",
      message: `Stop loss hit (${pnlPercent.toFixed(2)}% ≤ -${threshold}%)`,
      pnlPercent,
    };
  }
  return null;
}

/** Peak P&L % used for trail arming (high-water mark vs entry). */
export function peakProfitPercent(
  position: Pick<PaperPosition, "entryPrice" | "ltp" | "peakPrice">
): number {
  const peak = Math.max(
    position.peakPrice ?? position.entryPrice,
    position.ltp
  );
  return holdingPnlPercent(position.entryPrice, peak);
}

/**
 * Stage-1 trail arms once peak ≥ ~+2% (independent of a wider hard stop, e.g. −4%).
 * Stage-2 trail arms once peak ≥ take-profit % (default +5%) — not a hard exit.
 */
export function trailingArmThresholdPercent(
  _settings?: Pick<AppSettings, "takeProfitPercent" | "stopLossPercent">
): number {
  return 2;
}

/** Whether peak price has reached the stage-1 min-profit % (arms trailing stop). */
export function isTrailingStopArmed(
  position: Pick<PaperPosition, "entryPrice" | "ltp" | "peakPrice">,
  settings: Pick<AppSettings, "takeProfitPercent" | "stopLossPercent">
): boolean {
  const armAt = trailingArmThresholdPercent(settings);
  if (armAt <= 0) return true;
  return peakProfitPercent(position) >= armAt;
}

/**
 * Trail distance from peak:
 * - peak ≥ takeProfit% (e.g. +5%): trailingStopAfterTargetPercent (stage 2)
 * - else peak ≥ stage-1 arm (~+2%): trailingStopPercent (stage 1)
 */
export function resolveTrailingStopPercent(
  position: Pick<PaperPosition, "entryPrice" | "ltp" | "peakPrice">,
  settings: Pick<
    AppSettings,
    | "takeProfitPercent"
    | "stopLossPercent"
    | "trailingStopPercent"
    | "trailingStopAfterTargetPercent"
    | "autoTakeProfit"
  >
): number {
  const stage1 = settings.trailingStopPercent ?? 0;
  const stage2 =
    settings.trailingStopAfterTargetPercent ??
    settings.trailingStopPercent ??
    0;
  const target = settings.takeProfitPercent ?? 0;
  const peakPct = peakProfitPercent(position);
  // Stage 2: once peak has cleared the old hard-TP level, keep trailing (no hard exit).
  if (
    settings.autoTakeProfit !== false &&
    target > 0 &&
    peakPct >= target &&
    stage2 > 0
  ) {
    return stage2;
  }
  return stage1;
}

/** Whether a held position has reached the min-profit % gate for strategy SELL signals. */
export function meetsStrategySellProfitTarget(
  position: Pick<PaperPosition, "entryPrice" | "ltp">,
  settings: Pick<AppSettings, "takeProfitPercent">
): boolean {
  const target = settings.takeProfitPercent ?? 0;
  if (target <= 0) return true;
  return holdingPnlPercent(position.entryPrice, position.ltp) >= target;
}

/** Full position risk check: stop loss (first), trailing stop, optional fixed take profit, time exits, MIS square-off. */
export function evaluatePositionRiskExit(
  position: PaperPosition,
  settings: AppSettings,
  now = new Date(),
  market?: RiskExitMarketContext
): RiskExitSignal | null {
  const stopLoss = evaluateStopLossExit(position, settings, market);
  if (stopLoss) return stopLoss;

  const pnlPercent = holdingPnlPercent(position.entryPrice, position.ltp);
  const peak = Math.max(
    position.peakPrice ?? position.entryPrice,
    position.ltp
  );

  const trailPct = resolveTrailingStopPercent(position, settings);
  if (
    settings.autoTrailingStop &&
    trailPct > 0 &&
    peak > 0 &&
    isTrailingStopArmed(position, settings)
  ) {
    const floor = peak * (1 - trailPct / 100);
    if (position.ltp > 0 && position.ltp <= floor) {
      // Unadjusted peak after bonus/split looks like a trail hit — hold until CA sync.
      if (shouldSuppressExitForCaGap(market)) {
        return null;
      }
      const peakPct = peakProfitPercent(position);
      const stage =
        settings.autoTakeProfit !== false &&
        (settings.takeProfitPercent ?? 0) > 0 &&
        peakPct >= (settings.takeProfitPercent ?? 0)
          ? `stage-2 ≥+${settings.takeProfitPercent}%`
          : `stage-1 ≥+${trailingArmThresholdPercent(settings)}%`;
      return {
        symbol: position.symbol,
        exchange: position.exchange,
        reason: "trailing_stop",
        message: `Trailing stop (${trailPct}% from peak ₹${peak.toFixed(2)}, ${stage})`,
        pnlPercent,
      };
    }
  }

  // No hard take-profit exit at +5% — stage-2 trailing locks gains instead.

  if (
    isMisProduct(position.product, settings) &&
    isPastMisSquareOff(settings.squareOffTime, now)
  ) {
    return {
      symbol: position.symbol,
      exchange: position.exchange,
      reason: "mis_square_off",
      message: `MIS square-off (${settings.squareOffTime} IST)`,
      pnlPercent,
    };
  }

  const heldDays = daysHeldSince(position.entryTime, now);

  if ((settings.maxHoldDays ?? 0) > 0 && heldDays >= (settings.maxHoldDays ?? 0)) {
    return {
      symbol: position.symbol,
      exchange: position.exchange,
      reason: "max_hold_days",
      message: `Max hold ${settings.maxHoldDays} days (${heldDays.toFixed(1)}d held)`,
      pnlPercent,
    };
  }

  const noProgressDays = settings.noProgressDays ?? 0;
  const minGain = settings.noProgressMinPct ?? 0.5;
  if (noProgressDays > 0 && heldDays >= noProgressDays && pnlPercent < minGain) {
    return {
      symbol: position.symbol,
      exchange: position.exchange,
      reason: "no_progress",
      message: `No progress: ${heldDays.toFixed(1)}d held, ${pnlPercent.toFixed(2)}% < ${minGain}%`,
      pnlPercent,
    };
  }

  return null;
}

/** Update peak LTP on open positions after a quote refresh. */
export function ratchetPositionPeakPrices(
  positions: PaperPosition[] | undefined,
  ltpByKey: Record<string, number>
): PaperPosition[] {
  return (positions ?? []).map((p) => {
    const key = `${p.symbol.trim().toUpperCase()}:${(p.exchange || "NSE").trim().toUpperCase()}`;
    const ltp = ltpByKey[key] ?? p.ltp;
    const peak = Math.max(p.peakPrice ?? p.entryPrice, ltp);
    return { ...p, ltp, peakPrice: peak };
  });
}

/**
 * True when stored peak never left entry (within 1%) while price has moved —
 * usually means peakPrice was stripped on save and never persisted.
 */
export function isPeakStuckAtEntry(
  position: Pick<PaperPosition, "entryPrice" | "ltp" | "peakPrice">
): boolean {
  const entry = position.entryPrice;
  if (!(entry > 0)) return false;
  const peak = position.peakPrice ?? entry;
  if (peak > entry * 1.01) return false;
  const ltp = position.ltp > 0 ? position.ltp : entry;
  // Any meaningful move away from entry while peak still ≈ entry.
  return Math.abs(ltp - entry) / entry >= 0.02 || ltp > peak * 1.005;
}

/**
 * Recover missing high-water marks from Yahoo daily highs since entry.
 * One-shot per stuck position; after peak is saved above entry this no-ops.
 */
export async function repairStalePeaksFromYahooHistory(
  positions: PaperPosition[] | undefined,
  fetchHistory: (
    symbol: string,
    exchange: string,
    timeframe: "Day"
  ) => Promise<Array<{ date: Date; high: number }>>
): Promise<{ positions: PaperPosition[]; repaired: number }> {
  const list = positions ?? [];
  let repaired = 0;
  const out: PaperPosition[] = [];

  for (const p of list) {
    if (!isPeakStuckAtEntry(p)) {
      out.push(p);
      continue;
    }
    const entry = p.entryPrice;
    const storedPeak = p.peakPrice ?? entry;
    try {
      const bars = await fetchHistory(p.symbol, p.exchange || "NSE", "Day");
      const entryMs = p.entryTime ? Date.parse(p.entryTime) : NaN;
      const fromMs = Number.isFinite(entryMs)
        ? entryMs - 24 * 60 * 60 * 1000
        : 0;
      let histHigh = storedPeak;
      for (const b of bars) {
        const t = b.date?.getTime?.() ?? 0;
        if (fromMs > 0 && t < fromMs) continue;
        if (b.high > histHigh) histHigh = b.high;
      }
      const nextPeak = Math.max(
        storedPeak,
        histHigh,
        p.ltp > 0 ? p.ltp : 0,
        entry
      );
      if (nextPeak > storedPeak + 0.01) {
        repaired += 1;
        out.push({ ...p, peakPrice: nextPeak });
        continue;
      }
    } catch {
      /* keep stored */
    }
    out.push(p);
  }

  return { positions: out, repaired };
}

export function scanPaperHoldingsForRiskExits(
  holdings: PaperHoldingLike[],
  settings: AppSettings,
  now = new Date(),
  marketBySymbol?: Record<string, RiskExitMarketContext>
): RiskExitSignal[] {
  return holdings
    .map((h) =>
      evaluateHoldingRiskExit(
        h,
        settings,
        now,
        marketBySymbol?.[h.symbol.trim().toUpperCase()]
      )
    )
    .filter((x): x is RiskExitSignal => x != null);
}

export function canPlacePaperBuy(params: {
  balance: number;
  orderValue: number;
  holdingsCount: number;
  settings: AppSettings;
  todayRealizedLoss?: number;
  qty?: number;
  price?: number;
}): { allowed: boolean; message?: string } {
  const {
    balance,
    orderValue,
    holdingsCount,
    settings,
    todayRealizedLoss = 0,
    qty,
    price,
  } = params;

  const cashNeeded =
    qty != null && price != null
      ? paperBuyCashRequired(qty, price, settings)
      : orderValue;

  if (cashNeeded > balance) {
    return { allowed: false, message: "Insufficient paper balance" };
  }
  const maxOrder = effectivePaperOrderCap(settings);
  if (maxOrder > 0 && orderValue > maxOrder) {
    return {
      allowed: false,
      message: `Order exceeds paper max per trade (₹${maxOrder})`,
    };
  }
  const minOrder = effectivePaperMinOrderValue(settings);
  if (minOrder > 0 && orderValue < minOrder) {
    return {
      allowed: false,
      message: `Order below paper min purchase (₹${minOrder})`,
    };
  }
  if (holdingsCount >= (settings.maxPositions ?? 10)) {
    return {
      allowed: false,
      message: `Max positions (${settings.maxPositions}) reached`,
    };
  }
  if (
    settings.maxDailyLoss > 0 &&
    todayRealizedLoss >= settings.maxDailyLoss
  ) {
    return {
      allowed: false,
      message: `Max daily loss (${settings.maxDailyLoss}) reached`,
    };
  }
  return { allowed: true };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Execute full exit for one holding; returns updated paper state. */
export function paperSellHolding(
  state: PaperTradingState,
  holding: PaperHolding,
  meta: { reason: string; product?: string },
  options?: { simulateBrokerage?: boolean; product?: ZerodhaProduct }
): { state: PaperTradingState; trade: PaperTrade } | null {
  if (!holding.qty || holding.qty <= 0) return null;

  const price = holding.ltp > 0 ? holding.ltp : holding.avgPrice;
  const sym = holding.symbol.trim().toUpperCase();
  const ex = (holding.exchange || "NSE").trim().toUpperCase();
  const sellQty = holding.qty;
  const sellTurnover = sellQty * price;
  const product = (options?.product ?? meta.product ?? "CNC") as ZerodhaProduct;
  const simulate = options?.simulateBrokerage === true;

  const charges = simulate
    ? computeZerodhaCharges({ side: "SELL", qty: sellQty, price, product })
    : null;
  const cashIn = simulate
    ? -cashFlowForTrade("SELL", sellTurnover, charges!)
    : sellTurnover;
  const costBasis = holding.avgPrice * sellQty;
  const netPnl = round2(cashIn - costBasis);

  const now = new Date();
  const executedAt = now.toISOString();
  const timeStr = now.toLocaleString("en-IN", {
    timeZone: IST,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const dateStr = now.toLocaleDateString("en-CA", { timeZone: IST });

  const newTrade: PaperTrade = {
    id: `risk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${sym}`,
    time: timeStr,
    executedAt,
    symbol: sym,
    exchange: ex,
    side: "SELL",
    qty: sellQty,
    price,
    date: dateStr,
    strategyName: "Risk guard",
    reason: meta.reason,
    product,
    grossAmount: sellTurnover,
    netPnl,
    ...(charges
      ? {
          charges: charges.total,
          brokerage: charges.brokerage,
          stt: charges.stt,
          gst: charges.gst,
        }
      : {}),
  };

  const balance = round2((state.balance ?? 0) + cashIn);
  const holdings = (state.holdings ?? []).filter(
    (h) =>
      !(
        h.symbol.trim().toUpperCase() === sym &&
        (h.exchange || "NSE").trim().toUpperCase() === ex
      )
  );
  const trades = normalizePaperTrades(
    [newTrade, ...(state.trades ?? [])],
    []
  );

  return {
    state: { balance, holdings, trades },
    trade: newTrade,
  };
}

export function applyPaperRiskExits(
  state: PaperTradingState,
  settings: AppSettings,
  now = new Date(),
  marketBySymbol?: Record<string, RiskExitMarketContext>,
  freshPriceSymbols?: ReadonlySet<string>
): { state: PaperTradingState; exits: RiskExitSignal[] } {
  let current = ensurePositions(state);
  const exits: RiskExitSignal[] = [];
  const open = getOpenPositions(current);
  const hasFreshPrice = (symbol: string) =>
    !freshPriceSymbols || freshPriceSymbols.has(symbol.trim().toUpperCase());

  for (const position of open) {
    if (!hasFreshPrice(position.symbol)) continue;
    const signal = evaluatePositionRiskExit(
      position,
      settings,
      now,
      marketBySymbol?.[position.symbol.trim().toUpperCase()]
    );
    if (!signal) continue;

    const exitReason = mapRiskExitToReason(signal.reason);
    const price = position.ltp > 0 ? position.ltp : position.entryPrice;
    const result = executePortfolioDecision(
      current,
      {
        action: "SELL",
        symbol: position.symbol,
        exchange: position.exchange,
        ownerStrategyId: position.ownerStrategyId,
        ownerStrategyName: position.ownerStrategyName ?? "Risk guard",
        price,
        quantity: position.quantity,
        signalReason: signal.message,
        exitReason:
          signal.reason === "mis_square_off" ? "MIS_SQUARE_OFF" : exitReason,
        positionId: position.id,
      },
      {
        simulateBrokerage: settings.simulateBrokerage,
        product: settings.paperDefaultProduct,
      }
    );

    if (result.executed && result.trade) {
      current = result.state;
      exits.push({
        ...signal,
        qty: result.trade.qty,
        price: result.trade.price,
      });
    }
  }

  if (open.length === 0) {
    for (const signal of scanPaperHoldingsForRiskExits(
      current.holdings ?? [],
      settings,
      now,
      marketBySymbol
    )) {
      const holding = (current.holdings ?? []).find(
        (h) =>
          h.symbol.trim().toUpperCase() === signal.symbol.trim().toUpperCase() &&
          (h.exchange || "NSE").trim().toUpperCase() ===
            (signal.exchange || "NSE").trim().toUpperCase()
      );
      if (!holding || !hasFreshPrice(holding.symbol)) continue;

      const result = paperSellHolding(
        current,
        holding,
        {
          reason: signal.message,
          product: settings.paperDefaultProduct,
        },
        {
          simulateBrokerage: settings.simulateBrokerage,
          product: settings.paperDefaultProduct,
        }
      );
      if (result) {
        current = result.state;
        exits.push({
          ...signal,
          qty: result.trade.qty,
          price: result.trade.price,
        });
      }
    }
  }

  return { state: current, exits };
}
