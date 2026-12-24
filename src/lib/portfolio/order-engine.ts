import type { PaperTrade, PaperTradingState } from "@/lib/firebase";
import {
  cashFlowForTrade,
  computeZerodhaCharges,
  type ZerodhaProduct,
} from "@/lib/brokerage/zerodha-charges";
import { capPaperTradeHistory } from "@/lib/paper-trades/history-limit";
import { normalizePaperTrades } from "@/lib/paper-trades/normalize";
import {
  addPositionToState,
  addToOpenPosition,
  closePositionInState,
  createOpenPosition,
  ensurePositions,
  getOpenPositions,
} from "./position-manager";
import type { ExitReason, PortfolioDecision } from "./types";
import { formatBuyStrength } from "@/lib/paper-trading/balance";

const INITIAL_BALANCE = 1_000_000;
const IST = "Asia/Kolkata";

export interface OrderEngineOptions {
  simulateBrokerage?: boolean;
  product?: ZerodhaProduct;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function buildTrade(
  side: "BUY" | "SELL",
  sym: string,
  ex: string,
  qty: number,
  price: number,
  decision: PortfolioDecision,
  product: ZerodhaProduct,
  extra?: Partial<PaperTrade>
): PaperTrade {
  const now = new Date();
  return {
    id: `strat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${sym}`,
    time: now.toLocaleString("en-IN", {
      timeZone: IST,
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }),
    executedAt: now.toISOString(),
    symbol: sym,
    exchange: ex,
    side,
    qty,
    price,
    date: now.toLocaleDateString("en-CA", { timeZone: IST }),
    strategyId: decision.ownerStrategyId,
    ownerStrategyId: decision.ownerStrategyId,
    strategyName: decision.ownerStrategyName,
    reason: decision.signalReason,
    product,
    ...extra,
  };
}

function chargeFields(charges: ReturnType<typeof computeZerodhaCharges>) {
  return {
    charges: charges.total,
    brokerage: charges.brokerage,
    stt: charges.stt,
    gst: charges.gst,
    exchangeCharges: charges.exchangeCharges,
    sebiFees: charges.sebiFees,
    stampDuty: charges.stampDuty,
  };
}

/**
 * Order engine — only path that mutates positions + balance from portfolio decisions.
 */
export function executePortfolioDecision(
  state: PaperTradingState,
  decision: PortfolioDecision,
  options?: OrderEngineOptions
): {
  state: PaperTradingState;
  executed: boolean;
  message?: string;
  executedQty?: number;
  trade?: PaperTrade;
} {
  if (decision.action !== "BUY" && decision.action !== "SELL") {
    return { state, executed: false, message: decision.skipReason ?? "No action" };
  }

  let current = ensurePositions(state);
  const sym = decision.symbol.trim().toUpperCase();
  const ex = (decision.exchange || "NSE").trim().toUpperCase();
  const qty = Math.floor(decision.quantity ?? 0);
  if (qty <= 0) {
    return { state: current, executed: false, message: "Invalid quantity" };
  }
  const price = decision.price;
  if (!Number.isFinite(price) || price <= 0) {
    return { state: current, executed: false, message: "Invalid price" };
  }
  const product = (options?.product ?? "CNC") as ZerodhaProduct;
  const simulate = options?.simulateBrokerage === true;
  const balance = current.balance ?? INITIAL_BALANCE;
  const trades = [...(current.trades ?? [])];

  if (decision.action === "BUY") {
    const turnover = qty * price;
    const charges = computeZerodhaCharges({ side: "BUY", qty, price, product });
    const cashOut = simulate
      ? cashFlowForTrade("BUY", turnover, charges)
      : turnover;

    if (cashOut > balance) {
      return { state: current, executed: false, message: "Insufficient balance" };
    }

    const fillPrice = round2(price);
    // Risk % marks off market fill — charges affect cash only, not stop/target distance.
    const entryMark = fillPrice;
    const existingOpen = getOpenPositions(current, { symbol: sym, exchange: ex })[0];
    if (
      existingOpen &&
      decision.ownerStrategyId !== existingOpen.ownerStrategyId &&
      decision.ownerStrategyId !== "manual"
    ) {
      return {
        state: current,
        executed: false,
        message: `Add-on denied — position owned by ${existingOpen.ownerStrategyName ?? existingOpen.ownerStrategyId}`,
      };
    }

    const strength =
      decision.buySignalCount != null && decision.buySignalCount > 0
        ? formatBuyStrength(decision.buySignalCount)
        : undefined;

    let entryTime: string | undefined;
    let entryPrice: number;

    if (existingOpen) {
      current = addToOpenPosition(
        current,
        existingOpen.id,
        qty,
        entryMark,
        price
      );
      const updated = getOpenPositions(current, { symbol: sym, exchange: ex })[0];
      entryTime = existingOpen.entryTime;
      entryPrice = updated?.entryPrice ?? existingOpen.entryPrice;
    } else {
      const position = createOpenPosition({
        symbol: sym,
        exchange: ex,
        quantity: qty,
        entryPrice: entryMark,
        ltp: price,
        ownerStrategyId: decision.ownerStrategyId,
        ownerStrategyName: decision.ownerStrategyName,
        ownerStrategyType: decision.ownerStrategyType,
        ownerEntryArchetype: decision.ownerEntryArchetype,
        signalReason: decision.signalReason,
        product,
        buySignalCount: decision.buySignalCount,
        signalStrategyNames: decision.signalStrategyNames,
      });
      entryTime = position.entryTime;
      entryPrice = position.entryPrice;
      current = addPositionToState(current, position);
    }

    const newTrade = buildTrade("BUY", sym, ex, qty, price, decision, product, {
      grossAmount: turnover,
      entryTime,
      entryPrice,
      buySignalCount: decision.buySignalCount,
      signalStrategyNames: decision.signalStrategyNames,
      reason: strength
        ? `${decision.signalReason} · ${strength}`
        : decision.signalReason,
      ...chargeFields(charges),
    });
    return {
      state: {
        ...current,
        balance: round2(balance - cashOut),
        trades: capPaperTradeHistory(
          normalizePaperTrades([newTrade, ...trades], [])
        ),
      },
      executed: true,
      executedQty: qty,
      trade: newTrade,
    };
  }

  if (!decision.positionId) {
    return { state: current, executed: false, message: "No position to exit" };
  }

  const openForExit = getOpenPositions(current, { symbol: sym, exchange: ex }).find(
    (p) => p.id === decision.positionId
  );
  const requester = decision.ownerStrategyId;
  if (
    openForExit &&
    (!requester ||
      (requester !== openForExit.ownerStrategyId &&
        requester !== "manual" &&
        requester !== "risk_guard"))
  ) {
    return {
      state: current,
      executed: false,
      message: `Exit denied — position owned by ${openForExit.ownerStrategyName ?? openForExit.ownerStrategyId}`,
    };
  }

  const sellQty = qty;
  const sellTurnover = sellQty * price;
  const charges = computeZerodhaCharges({ side: "SELL", qty: sellQty, price, product });
  const cashIn = simulate
    ? -cashFlowForTrade("SELL", sellTurnover, charges)
    : sellTurnover;

  const closed = closePositionInState(
    current,
    decision.positionId,
    price,
    (decision.exitReason ?? "OWNER_STRATEGY_EXIT") as ExitReason,
    sellQty
  );
  if (closed.closedQty <= 0 || !closed.position) {
    return { state: current, executed: false, message: "Failed to close position" };
  }

  const pos = closed.position;
  const costBasis = pos.entryPrice * closed.closedQty;
  const netPnl = round2(cashIn - costBasis);

  const newTrade = buildTrade(
    "SELL",
    sym,
    ex,
    closed.closedQty,
    price,
    decision,
    product,
    {
      grossAmount: sellTurnover,
      netPnl,
      exitReason: decision.exitReason ?? "OWNER_STRATEGY_EXIT",
      entryTime: pos.entryTime,
      entryPrice: pos.entryPrice,
      exitTime: pos.exitTime,
      exitPrice: price,
      signalStrategyNames: pos.signalStrategyNames,
      ...chargeFields(charges),
    }
  );

  return {
    state: {
      ...closed.state,
      balance: round2(balance + cashIn),
      trades: capPaperTradeHistory(
        normalizePaperTrades([newTrade, ...trades], [])
      ),
    },
    executed: true,
    executedQty: closed.closedQty,
    trade: newTrade,
  };
}
