import type {
  PaperChargeAdjustment,
  PaperHolding,
  PaperTrade,
  PaperTradingState,
} from "@/lib/firebase";
import type { PaperPosition } from "@/lib/portfolio/types";
import { sanitizeForFirestore } from "@/lib/audit/sanitize-audit";
import { capPaperTradeHistory } from "@/lib/paper-trades/history-limit";

function finiteNumber(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** Firestore rejects undefined and NaN anywhere in a document. */
export function sanitizePaperTradingPayload(state: {
  balance?: number;
  holdings?: PaperHolding[];
  positions?: PaperPosition[];
  trades?: PaperTrade[];
  chargeReconciliationV1?: boolean;
  chargeReconciliationStatus?: PaperTradingState["chargeReconciliationStatus"];
  chargeAdjustments?: PaperChargeAdjustment[];
}): {
  balance: number;
  holdings: PaperHolding[];
  positions: PaperPosition[];
  trades: PaperTrade[];
  chargeReconciliationV1?: boolean;
  chargeReconciliationStatus?: PaperTradingState["chargeReconciliationStatus"];
  chargeAdjustments?: PaperChargeAdjustment[];
} {
  const holdings = (state.holdings ?? []).slice(0, 200).map((h) => ({
    symbol: String(h.symbol ?? "").trim().toUpperCase(),
    exchange: String(h.exchange ?? "NSE").trim().toUpperCase(),
    qty: finiteNumber(h.qty),
    avgPrice: finiteNumber(h.avgPrice),
    ltp: finiteNumber(h.ltp, finiteNumber(h.avgPrice)),
    ...(h.ownerStrategyId ? { ownerStrategyId: h.ownerStrategyId } : {}),
    ...(h.ownerStrategyName ? { ownerStrategyName: h.ownerStrategyName } : {}),
    ...(h.buySignalCount != null && h.buySignalCount > 0
      ? { buySignalCount: finiteNumber(h.buySignalCount) }
      : {}),
  }));

  const positions = (state.positions ?? []).slice(0, 200).map((p) => {
    const row: PaperPosition = {
      id: String(p.id),
      symbol: String(p.symbol ?? "").trim().toUpperCase(),
      exchange: String(p.exchange ?? "NSE").trim().toUpperCase(),
      quantity: finiteNumber(p.quantity),
      entryPrice: finiteNumber(p.entryPrice),
      ltp: finiteNumber(p.ltp, finiteNumber(p.entryPrice)),
      ownerStrategyId: String(p.ownerStrategyId ?? "manual"),
      state: p.state,
      entryTime: String(p.entryTime ?? new Date().toISOString()),
    };
    if (p.ownerStrategyName) row.ownerStrategyName = p.ownerStrategyName;
    if (p.ownerStrategyType) row.ownerStrategyType = p.ownerStrategyType;
    if (p.ownerEntryArchetype) row.ownerEntryArchetype = p.ownerEntryArchetype;
    if (p.signalReason) row.signalReason = p.signalReason;
    if (p.stopLoss != null) row.stopLoss = finiteNumber(p.stopLoss);
    if (p.target != null) row.target = finiteNumber(p.target);
    if (p.exitTime) row.exitTime = p.exitTime;
    if (p.exitPrice != null) row.exitPrice = finiteNumber(p.exitPrice);
    if (p.exitReason) row.exitReason = p.exitReason;
    if (p.product) row.product = p.product;
    if (p.buySignalCount != null && p.buySignalCount > 0) {
      row.buySignalCount = finiteNumber(p.buySignalCount);
    }
    if (p.signalStrategyNames?.length) {
      row.signalStrategyNames = p.signalStrategyNames.map((n) => String(n).trim()).filter(Boolean);
    }
    // High-water mark for trailing stop — must persist or trail always sees peak=entry.
    const peak = finiteNumber(p.peakPrice, 0);
    if (peak > 0) {
      row.peakPrice = Math.max(peak, row.ltp, row.entryPrice);
    }
    return row;
  });

  const trades = capPaperTradeHistory(state.trades ?? []).map((t) => {
    const row: PaperTrade = {
      id: String(t.id),
      time: String(t.time ?? ""),
      symbol: String(t.symbol ?? "").trim().toUpperCase(),
      exchange: String(t.exchange ?? "NSE").trim().toUpperCase(),
      side: t.side,
      qty: finiteNumber(t.qty),
      price: finiteNumber(t.price),
    };
    if (t.executedAt) row.executedAt = t.executedAt;
    if (t.date) row.date = t.date;
    if (t.strategyId) row.strategyId = t.strategyId;
    if (t.ownerStrategyId) row.ownerStrategyId = t.ownerStrategyId;
    if (t.strategyName) row.strategyName = t.strategyName;
    if (t.reason) row.reason = t.reason;
    if (t.product) row.product = t.product;
    if (t.charges != null) row.charges = finiteNumber(t.charges);
    if (t.brokerage != null) row.brokerage = finiteNumber(t.brokerage);
    if (t.stt != null) row.stt = finiteNumber(t.stt);
    if (t.gst != null) row.gst = finiteNumber(t.gst);
    if (t.netPnl != null) row.netPnl = finiteNumber(t.netPnl);
    if (t.grossAmount != null) row.grossAmount = finiteNumber(t.grossAmount);
    if (t.entryTime) row.entryTime = t.entryTime;
    if (t.entryPrice != null) row.entryPrice = finiteNumber(t.entryPrice);
    if (t.exitTime) row.exitTime = t.exitTime;
    if (t.exitPrice != null) row.exitPrice = finiteNumber(t.exitPrice);
    if (t.exitReason) row.exitReason = t.exitReason;
    if (t.buySignalCount != null && t.buySignalCount > 0) {
      row.buySignalCount = finiteNumber(t.buySignalCount);
    }
    if (t.signalStrategyNames?.length) {
      row.signalStrategyNames = t.signalStrategyNames.map((n) => String(n).trim()).filter(Boolean);
    }
    if (t.exchangeCharges != null) row.exchangeCharges = finiteNumber(t.exchangeCharges);
    if (t.sebiFees != null) row.sebiFees = finiteNumber(t.sebiFees);
    if (t.stampDuty != null) row.stampDuty = finiteNumber(t.stampDuty);
    return row;
  });

  const adjustments = (state.chargeAdjustments ?? []).slice(0, 20).map((row) => ({
    id: String(row.id ?? "charge-recon-v1"),
    time: String(row.time ?? ""),
    reason: String(row.reason ?? ""),
    charges: finiteNumber(row.charges),
    cashBefore: finiteNumber(row.cashBefore),
    cashAfter: finiteNumber(row.cashAfter),
    tradeCount: finiteNumber(row.tradeCount),
    startingBalance: finiteNumber(row.startingBalance),
  }));

  return sanitizeForFirestore({
    balance: finiteNumber(state.balance),
    holdings,
    positions,
    trades,
    ...(state.chargeReconciliationV1 === true
      ? { chargeReconciliationV1: true }
      : {}),
    ...(state.chargeReconciliationStatus
      ? { chargeReconciliationStatus: state.chargeReconciliationStatus }
      : {}),
    ...(adjustments.length > 0 ? { chargeAdjustments: adjustments } : {}),
  }) as {
    balance: number;
    holdings: PaperHolding[];
    positions: PaperPosition[];
    trades: PaperTrade[];
    chargeReconciliationV1?: boolean;
    chargeReconciliationStatus?: PaperTradingState["chargeReconciliationStatus"];
    chargeAdjustments?: PaperChargeAdjustment[];
  };
}

export function sanitizePaperTradingState(
  state: PaperTradingState
): ReturnType<typeof sanitizePaperTradingPayload> {
  return sanitizePaperTradingPayload(state);
}
