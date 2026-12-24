import type { PaperTrade, PaperTradingState } from "@/lib/firebase";
import {
  computeZerodhaCharges,
  type ZerodhaProduct,
} from "@/lib/brokerage/zerodha-charges";
import { PAPER_TRADE_HISTORY_LIMIT } from "@/lib/paper-trades/history-limit";

export const CHARGE_RECONCILIATION_FLAG = "chargeReconciliationV1";

export type ChargeReconciliationStatus =
  | "applied"
  | "already_net"
  | "reapplied"
  | "unresolved"
  | "unchanged";

export interface PaperChargeAdjustment {
  id: string;
  time: string;
  reason: string;
  charges: number;
  cashBefore: number;
  cashAfter: number;
  tradeCount: number;
  startingBalance: number;
}

export interface ChargeReconciliationResult {
  state: PaperTradingState;
  changed: boolean;
  status: ChargeReconciliationStatus;
  charges: number;
  detail: string;
}

const TOLERANCE = 1;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function productOf(trade: PaperTrade): ZerodhaProduct {
  const product = String(trade.product ?? "CNC").toUpperCase();
  if (product === "MIS" || product === "NRML" || product === "CNC") return product;
  return "CNC";
}

function turnoverOf(trade: PaperTrade): number {
  if (typeof trade.grossAmount === "number" && Number.isFinite(trade.grossAmount)) {
    return trade.grossAmount;
  }
  return trade.qty * trade.price;
}

export function expectedTradeCharges(trade: PaperTrade): number {
  return computeZerodhaCharges({
    side: trade.side,
    qty: trade.qty,
    price: trade.price,
    product: productOf(trade),
  }).total;
}

export function paperChargeAdjustmentTotal(state: {
  chargeAdjustments?: { charges?: number }[];
}): number {
  return round2(
    (state.chargeAdjustments ?? []).reduce((sum, row) => sum + (Number(row.charges) || 0), 0)
  );
}

function reconstructCash(
  trades: PaperTrade[],
  startingBalance: number
): { grossCash: number; netCash: number; charges: number } {
  let grossCash = startingBalance;
  let charges = 0;
  for (const trade of trades) {
    const turnover = turnoverOf(trade);
    const charge = expectedTradeCharges(trade);
    charges += charge;
    if (trade.side === "BUY") grossCash -= turnover;
    else if (trade.side === "SELL") grossCash += turnover;
  }
  charges = round2(charges);
  grossCash = round2(grossCash);
  return { grossCash, netCash: round2(grossCash - charges), charges };
}

/**
 * Post a separate cash adjustment for historical fills whose charges were never
 * deducted. Existing trade rows are left unchanged.
 */
export function reconcileHistoricalPaperCharges(
  state: PaperTradingState,
  startingBalance: number,
  now = new Date()
): ChargeReconciliationResult {
  const existing = state.chargeAdjustments?.[0];
  if (state.chargeReconciliationV1 === true && existing) {
    if (Math.abs(state.balance - existing.cashAfter) <= TOLERANCE) {
      return {
        state,
        changed: false,
        status: "unchanged",
        charges: existing.charges,
        detail: "Historical charges were already adjusted.",
      };
    }
    if (Math.abs(state.balance - existing.cashBefore) <= TOLERANCE) {
      return {
        state: { ...state, balance: existing.cashAfter },
        changed: true,
        status: "reapplied",
        charges: existing.charges,
        detail: "Reapplied the existing charge adjustment after cash was restored.",
      };
    }
    return {
      state,
      changed: false,
      status: "unresolved",
      charges: existing.charges,
      detail: "Stored cash no longer matches the posted charge adjustment.",
    };
  }

  if (state.chargeReconciliationV1 === true) {
    return {
      state,
      changed: false,
      status: "unchanged",
      charges: 0,
      detail: "Charge reconciliation already completed.",
    };
  }

  const trades = state.trades ?? [];
  if (trades.length === 0) {
    return {
      state: {
        ...state,
        chargeReconciliationV1: true,
        chargeReconciliationStatus: "already_net",
      },
      changed: true,
      status: "already_net",
      charges: 0,
      detail: "No paper fills to reconcile.",
    };
  }

  const { grossCash, netCash, charges } = reconstructCash(trades, startingBalance);
  const balance = round2(state.balance);

  if (Math.abs(balance - netCash) <= TOLERANCE) {
    return {
      state: {
        ...state,
        chargeReconciliationV1: true,
        chargeReconciliationStatus: "already_net",
      },
      changed: true,
      status: "already_net",
      charges,
      detail: "Cash already matches charges computed from stored quantity and price.",
    };
  }

  const historyComplete = trades.length < PAPER_TRADE_HISTORY_LIMIT;
  if (
    historyComplete &&
    charges > TOLERANCE &&
    Math.abs(balance - grossCash) <= TOLERANCE
  ) {
    const cashAfter = round2(balance - charges);
    const adjustment: PaperChargeAdjustment = {
      id: "charge-recon-v1",
      time: now.toISOString(),
      reason: "Historical paper charges were not deducted from cash",
      charges,
      cashBefore: balance,
      cashAfter,
      tradeCount: trades.length,
      startingBalance,
    };
    return {
      state: {
        ...state,
        balance: cashAfter,
        chargeReconciliationV1: true,
        chargeReconciliationStatus: "applied",
        chargeAdjustments: [adjustment],
      },
      changed: true,
      status: "applied",
      charges,
      detail: `Posted a ₹${charges.toFixed(2)} charge adjustment. Trade fills were not edited.`,
    };
  }

  return {
    state: {
      ...state,
      chargeReconciliationStatus: "unresolved",
    },
    changed: state.chargeReconciliationStatus !== "unresolved",
    status: "unresolved",
    charges,
    detail: historyComplete
      ? "Cash matches neither gross turnover nor charge-adjusted cash, so no adjustment was posted."
      : "Trade history is at the retention limit, so cash was left unchanged.",
  };
}
