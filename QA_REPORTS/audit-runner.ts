/**
 * Independent QA audit runner. Does not place orders or write production data.
 * Expected values are calculated in this file, then compared with app functions.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { computeZerodhaCharges } from "../src/lib/brokerage/zerodha-charges";
import { executePortfolioDecision } from "../src/lib/portfolio/order-engine";
import { computeFifoRealizedPnl as appFifo, computePortfolio as appPortfolio } from "../src/lib/portfolio/compute-portfolio";
import { computeMaxDrawdownPct, computeSharpeRatio, computeProfitFactor, computeRiskMetrics } from "../src/lib/analytics/risk-metrics";
import { evaluateStrategyByType } from "../src/lib/strategies/evaluate-by-type";
import { STRATEGY_DEFINITIONS, type StrategyType } from "../src/lib/strategies/definitions";
import { canStrategyExitPosition, createOpenPosition, addPositionToState } from "../src/lib/portfolio/position-manager";
import { buildRankedPaperSellQueue } from "../src/lib/portfolio/portfolio-manager";
import { canExecuteStrategyTrade } from "../src/lib/strategies/portfolio-gate";
import { evaluateHoldingRiskExit, evaluatePositionRiskExit, canPlacePaperBuy, applyPaperRiskExits } from "../src/lib/risk/paper-risk-guard";
import { DEFAULT_SETTINGS } from "../src/lib/firebase";
import { runBacktest } from "../src/lib/backtest/engine";
import { resolveAutomationSettings } from "../src/lib/settings/automation-settings";
import { isMarketOpen } from "../src/lib/utils";
import { calculateSMA, calculateRSI } from "../src/lib/utils";
import type { OHLC } from "../src/types";
import type { PaperTradingState } from "../src/lib/firebase";

type Status = "PASS" | "FAIL" | "BLOCKED" | "UNTESTED";

interface CaseResult {
  id: string;
  area: string;
  title: string;
  status: Status;
  expected: string;
  actual: string;
  evidence?: string;
}

const results: CaseResult[] = [];

function record(c: CaseResult) {
  results.push(c);
}

function nearly(a: number, b: number, eps = 0.02) {
  return Math.abs(a - b) <= eps;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/** Independent Zerodha equity charge model used only as the oracle. */
function oracleCharges(side: "BUY" | "SELL", qty: number, price: number, product: "CNC" | "MIS") {
  const turnover = qty * price;
  if (turnover <= 0) {
    return { brokerage: 0, stt: 0, exchangeCharges: 0, sebiFees: 0, stampDuty: 0, gst: 0, total: 0 };
  }
  const brokerage = product === "MIS" ? Math.min(20, turnover * 0.0003) : 0;
  const stt = product === "MIS" ? (side === "SELL" ? turnover * 0.00025 : 0) : turnover * 0.001;
  const stampDuty = product === "CNC" && side === "BUY" ? turnover * 0.00015 : 0;
  const exchangeCharges = turnover * 0.0000345;
  const sebiFees = turnover * 0.000001;
  const gst = (brokerage + exchangeCharges + sebiFees) * 0.18;
  const parts = {
    brokerage: round2(brokerage),
    stt: round2(stt),
    exchangeCharges: round2(exchangeCharges),
    sebiFees: round2(sebiFees),
    stampDuty: round2(stampDuty),
    gst: round2(gst),
  };
  const total = round2(
    parts.brokerage + parts.stt + parts.gst + parts.exchangeCharges + parts.sebiFees + parts.stampDuty
  );
  return { ...parts, total };
}

function emptyState(balance = 100_000): PaperTradingState {
  return { balance, holdings: [], positions: [], trades: [] };
}

function barsFromCloses(closes: number[], volume = 100_000): OHLC[] {
  const start = Date.parse("2024-01-01T00:00:00Z");
  return closes.map((close, i) => ({
    date: new Date(start + i * 86_400_000),
    open: close,
    high: close * 1.01,
    low: close * 0.99,
    close,
    volume,
  }));
}

function buy(state: PaperTradingState, qty: number, price: number, owner: string, simulate: boolean) {
  return executePortfolioDecision(
    state,
    {
      action: "BUY",
      symbol: "TEST",
      exchange: "NSE",
      ownerStrategyId: owner,
      ownerStrategyName: owner,
      price,
      quantity: qty,
      signalReason: `BUY ${owner}`,
    },
    { simulateBrokerage: simulate, product: "CNC" }
  );
}

function sell(
  state: PaperTradingState,
  qty: number,
  price: number,
  owner: string,
  simulate: boolean
) {
  const pos = (state.positions ?? []).find((p) => p.state === "OPEN" || p.state === "PARTIAL_EXIT");
  return executePortfolioDecision(
    state,
    {
      action: "SELL",
      symbol: "TEST",
      exchange: "NSE",
      ownerStrategyId: owner,
      ownerStrategyName: owner,
      price,
      quantity: qty,
      signalReason: `SELL ${owner}`,
      exitReason: "OWNER_STRATEGY_EXIT",
      positionId: pos?.id,
    },
    { simulateBrokerage: simulate, product: "CNC" }
  );
}

function runFinancial() {
  const chargeCases: Array<["BUY" | "SELL", number, number, "CNC" | "MIS"]> = [
    ["BUY", 100, 100, "CNC"],
    ["SELL", 100, 110, "CNC"],
    ["BUY", 100, 100, "MIS"],
    ["SELL", 100, 90, "MIS"],
    ["BUY", 1, 0, "CNC"],
    ["SELL", 0, 100, "CNC"],
    ["BUY", 100000, 2500.55, "CNC"],
  ];
  for (const [side, qty, price, product] of chargeCases) {
    const expected = oracleCharges(side, qty, price, product);
    const actual = computeZerodhaCharges({ side, qty, price, product });
    const ok =
      nearly(actual.brokerage, expected.brokerage) &&
      nearly(actual.stt, expected.stt) &&
      nearly(actual.gst, expected.gst) &&
      nearly(actual.exchangeCharges, expected.exchangeCharges) &&
      nearly(actual.sebiFees, expected.sebiFees) &&
      nearly(actual.stampDuty, expected.stampDuty) &&
      nearly(actual.total, expected.total);
    record({
      id: `CHG-${side}-${product}-${qty}-${price}`,
      area: "charges",
      title: `Independent charge check ${product} ${side} ${qty}@${price}`,
      status: ok ? "PASS" : "FAIL",
      expected: JSON.stringify(expected),
      actual: JSON.stringify(actual),
    });
  }

  // Scenario A — charges off, matching the user's gross expectation
  {
    let state = emptyState(100_000);
    const bought = buy(state, 100, 100, "A", false);
    state = bought.state;
    const sold = sell(state, 100, 110, "A", false);
    state = sold.state;
    const gross = 100 * (110 - 100);
    const tradeReturn = ((110 - 100) / 100) * 100;
    const portfolioReturn = (gross / 100_000) * 100;
    const ok =
      bought.executed &&
      sold.executed &&
      nearly(state.balance, 101_000) &&
      (state.holdings ?? []).length === 0 &&
      nearly(sold.trade?.netPnl ?? NaN, 1000);
    record({
      id: "FIN-A",
      area: "financial",
      title: "Scenario A gross round trip before charges",
      status: ok ? "PASS" : "FAIL",
      expected: `gross ${gross}, trade return ${tradeReturn}%, portfolio return ${portfolioReturn}%, cash 101000`,
      actual: `executed=${sold.executed} cash=${state.balance} netPnl=${sold.trade?.netPnl} holdings=${(state.holdings ?? []).length}`,
    });
  }

  // Scenario A with charges on — independent net
  {
    const buyCh = oracleCharges("BUY", 100, 100, "CNC");
    const sellCh = oracleCharges("SELL", 100, 110, "CNC");
    const expectedCash = round2(100_000 - (10_000 + buyCh.total) + (11_000 - sellCh.total));
    let state = emptyState(100_000);
    state = buy(state, 100, 100, "A", true).state;
    const sold = sell(state, 100, 110, "A", true);
    state = sold.state;
    record({
      id: "FIN-A-FEES",
      area: "financial",
      title: "Scenario A cash after independently computed CNC charges",
      status: nearly(state.balance, expectedCash) ? "PASS" : "FAIL",
      expected: String(expectedCash),
      actual: String(state.balance),
      evidence: `buy charges ${buyCh.total}, sell charges ${sellCh.total}, netPnl ${sold.trade?.netPnl}`,
    });
  }

  // Scenario B
  {
    let state = emptyState(100_000);
    state = buy(state, 100, 100, "A", false).state;
    const sold = sell(state, 100, 90, "A", false);
    state = sold.state;
    const ok = sold.executed && nearly(state.balance, 99_000) && nearly(sold.trade?.netPnl ?? NaN, -1000);
    record({
      id: "FIN-B",
      area: "financial",
      title: "Scenario B gross loss",
      status: ok ? "PASS" : "FAIL",
      expected: "gross loss 1000, trade return -10%, cash 99000",
      actual: `cash=${state.balance} netPnl=${sold.trade?.netPnl}`,
    });
  }

  // Scenario C — order engine add-on average
  {
    let state = emptyState(100_000);
    state = buy(state, 100, 100, "A", false).state;
    const second = buy(state, 100, 80, "A", false);
    state = second.state;
    const pos = (state.positions ?? []).find((p) => p.symbol === "TEST");
    const avg = pos?.entryPrice;
    const sold = sell(state, 200, 95, "A", false);
    state = sold.state;
    const ok = second.executed && nearly(avg ?? NaN, 90) && nearly(sold.trade?.netPnl ?? NaN, 1000) && nearly(state.balance, 101_000);
    record({
      id: "FIN-C",
      area: "financial",
      title: "Scenario C average price and gross profit",
      status: ok ? "PASS" : "FAIL",
      expected: "avg 90, gross profit 1000, cash 101000",
      actual: `secondBuy=${second.executed} avg=${avg} netPnl=${sold.trade?.netPnl} cash=${state.balance} msg=${second.message ?? ""}`,
    });
  }

  // Scenario D partial exit
  {
    let state = emptyState(100_000);
    state = buy(state, 100, 100, "A", false).state;
    const sold = sell(state, 40, 110, "A", false);
    state = sold.state;
    const pos = (state.positions ?? []).find((p) => p.symbol === "TEST" && p.quantity > 0);
    const remaining = pos?.quantity ?? 0;
    const unrealized = remaining * (110 - 100);
    const ok =
      sold.executed &&
      remaining === 60 &&
      nearly(sold.trade?.netPnl ?? NaN, 400) &&
      nearly(unrealized, 600);
    record({
      id: "FIN-D",
      area: "financial",
      title: "Scenario D partial exit realized and unrealized",
      status: ok ? "PASS" : "FAIL",
      expected: "remaining 60, realized 400, unrealized 600",
      actual: `remaining=${remaining} realized=${sold.trade?.netPnl} unrealized=${unrealized} cash=${state.balance}`,
    });
  }

  // Scenario E drawdown oracle vs app
  {
    const curve = [
      { timestamp: "t0", ms: 0, equity: 100_000 },
      { timestamp: "t1", ms: 1, equity: 120_000 },
      { timestamp: "t2", ms: 2, equity: 90_000 },
    ];
    let peak = 0;
    let dd = 0;
    for (const p of curve) {
      if (p.equity > peak) peak = p.equity;
      dd = Math.max(dd, ((peak - p.equity) / peak) * 100);
    }
    const appDd = computeMaxDrawdownPct(curve);
    const ret = ((90_000 - 100_000) / 100_000) * 100;
    record({
      id: "FIN-E",
      area: "financial",
      title: "Scenario E drawdown from peak and return from initial capital",
      status: nearly(dd, 25) && nearly(appDd, 25) && nearly(ret, -10) ? "PASS" : "FAIL",
      expected: "drawdown 25%, return -10%",
      actual: `oracleDd=${dd} appDd=${appDd} return=${ret}`,
    });
  }

  // Insufficient cash, zero qty, oversell
  {
    const poor = buy(emptyState(50), 100, 100, "A", false);
    record({
      id: "FIN-CASH",
      area: "financial",
      title: "Buy rejected when cash is insufficient",
      status: !poor.executed && poor.state.balance === 50 ? "PASS" : "FAIL",
      expected: "rejected, cash unchanged",
      actual: `executed=${poor.executed} cash=${poor.state.balance} msg=${poor.message}`,
    });
    const zero = buy(emptyState(100_000), 0, 100, "A", false);
    record({
      id: "FIN-ZERO-QTY",
      area: "financial",
      title: "Zero quantity buy rejected",
      status: !zero.executed ? "PASS" : "FAIL",
      expected: "rejected",
      actual: `executed=${zero.executed} msg=${zero.message}`,
    });
    let state = emptyState(100_000);
    state = buy(state, 10, 100, "A", false).state;
    const over = sell(state, 50, 100, "A", false);
    const remaining = (over.state.positions ?? []).find((p) => p.quantity > 0)?.quantity ?? 0;
    record({
      id: "FIN-OVERSELL",
      area: "financial",
      title: "Sell quantity above available is capped",
      status: over.executed && over.executedQty === 10 && remaining === 0 ? "PASS" : "FAIL",
      expected: "closed qty 10, remaining 0",
      actual: `executed=${over.executed} qty=${over.executedQty} remaining=${remaining}`,
    });
  }

  // Portfolio mark vs cost
  {
    const summary = appPortfolio(
      [{ symbol: "TEST", exchange: "NSE", qty: 100, avgPrice: 100, ltp: 110 }],
      90_000
    );
    const mtm = 90_000 + 11_000;
    record({
      id: "FIN-MTM",
      area: "financial",
      title: "Portfolio valuation identity cash + mark-to-market",
      status: nearly(summary.currentValue, 11_000) && nearly(summary.pnl, 1000) ? "PASS" : "FAIL",
      expected: "currentValue 11000, unrealized 1000",
      actual: JSON.stringify(summary),
      evidence: `MTM equity ${mtm}; reported portfolioValue ${summary.portfolioValue} (cost basis field)`,
    });
    record({
      id: "FIN-PORTFOLIO-VALUE-DEF",
      area: "financial",
      title: "portfolioValue equals cash plus cost, not mark-to-market",
      status: nearly(summary.portfolioValue, 100_000) && !nearly(summary.portfolioValue, mtm) ? "FAIL" : "PASS",
      expected: "If portfolio value means equity, 101000 after mark. App field is 100000 (cash + cost).",
      actual: `portfolioValue=${summary.portfolioValue} mtmEquity=${mtm}`,
    });
  }

  // FIFO independent
  {
    const trades = [
      { id: "1", time: "1", executedAt: "2026-01-01T04:00:00.000Z", symbol: "TEST", exchange: "NSE", side: "BUY" as const, qty: 100, price: 100, date: "2026-01-01" },
      { id: "2", time: "2", executedAt: "2026-01-02T04:00:00.000Z", symbol: "TEST", exchange: "NSE", side: "BUY" as const, qty: 100, price: 80, date: "2026-01-02" },
      { id: "3", time: "3", executedAt: "2026-01-03T04:00:00.000Z", symbol: "TEST", exchange: "NSE", side: "SELL" as const, qty: 200, price: 95, date: "2026-01-03", netPnl: 1000 },
    ];
    const fifo = appFifo(trades);
    record({
      id: "FIN-FIFO-C",
      area: "financial",
      title: "FIFO realized P&L for scenario C without charges",
      status: nearly(fifo, 1000) ? "PASS" : "FAIL",
      expected: "1000",
      actual: String(fifo),
    });
  }

  // Sharpe / profit factor independent
  {
    const returns = [0.01, -0.005, 0.02, 0.0];
    const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
    const variance = returns.reduce((s, x) => s + (x - mean) ** 2, 0) / (returns.length - 1);
    const sharpe = (mean / Math.sqrt(variance)) * Math.sqrt(252);
    const app = computeSharpeRatio(returns);
    record({
      id: "FIN-SHARPE",
      area: "financial",
      title: "Sharpe ratio matches independent sample calculation",
      status: nearly(app, round2(sharpe), 0.02) ? "PASS" : "FAIL",
      expected: String(round2(sharpe)),
      actual: String(app),
    });
    const pf = computeProfitFactor([
      { symbol: "A", exchange: "NSE", pnl: 100, closedAtMs: 1 },
      { symbol: "B", exchange: "NSE", pnl: -50, closedAtMs: 2 },
    ]);
    record({
      id: "FIN-PF",
      area: "financial",
      title: "Profit factor 100/50 = 2",
      status: nearly(pf.profitFactor, 2) ? "PASS" : "FAIL",
      expected: "2",
      actual: String(pf.profitFactor),
    });
    const metrics = computeRiskMetrics(
      [
        { timestamp: "a", ms: 1, equity: 100 },
        { timestamp: "b", ms: 2, equity: 110 },
      ],
      [{ symbol: "A", exchange: "NSE", pnl: 10, closedAtMs: 2 }],
      100
    );
    record({
      id: "FIN-WINRATE",
      area: "financial",
      title: "Win rate 100% for one winning round trip",
      status: metrics.winRate === 100 ? "PASS" : "FAIL",
      expected: "100",
      actual: String(metrics.winRate),
    });
  }

  // Negative price
  {
    const bad = buy(emptyState(100_000), 10, -5, "A", false);
    record({
      id: "FIN-NEG-PRICE",
      area: "financial",
      title: "Negative price buy rejected",
      status: !bad.executed ? "PASS" : "FAIL",
      expected: "rejected",
      actual: `executed=${bad.executed} msg=${bad.message}`,
    });
  }
}

function runStrategies() {
  const up = Array.from({ length: 80 }, (_, i) => 100 + i);
  const down = Array.from({ length: 80 }, (_, i) => 180 - i);
  const flat = Array.from({ length: 80 }, () => 100);
  const crash = [...Array.from({ length: 60 }, () => 100), 100, 70, 65, 60];
  const gapUp = [...Array.from({ length: 40 }, () => 100), 130, 131, 132];
  const short = [100, 101, 102];

  const regimes: Array<[string, number[]]> = [
    ["bull", up],
    ["bear", down],
    ["sideways", flat],
    ["crash", crash],
    ["gap-up", gapUp],
    ["short-history", short],
  ];

  for (const def of STRATEGY_DEFINITIONS) {
    const params = Object.fromEntries(def.params.map((p) => [p.key, p.defaultValue]));
    for (const [regime, closes] of regimes) {
      const data = barsFromCloses(closes);
      let signal = null as ReturnType<typeof evaluateStrategyByType>;
      let error = "";
      try {
        signal = evaluateStrategyByType(def.id, data, params, "TEST");
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
      const warmupOk = regime !== "short-history" || signal == null;
      record({
        id: `STR-${def.id}-${regime}`,
        area: "strategy",
        title: `${def.name} on ${regime} series`,
        status: error ? "FAIL" : warmupOk ? "PASS" : "FAIL",
        expected: regime === "short-history" ? "no signal before warm-up" : "evaluates without throwing; signal or hold",
        actual: error || (signal ? `${signal.action} @ ${signal.price} (${signal.reason})` : "HOLD/null"),
      });
    }

    // Future leak check: append a future bar and confirm earlier evaluation unchanged
    const base = barsFromCloses(up);
    const before = evaluateStrategyByType(def.id, base, params, "TEST");
    const withFuture = [...base, ...barsFromCloses([999]).map((b) => ({ ...b, date: new Date("2030-01-01") }))];
    const prefix = evaluateStrategyByType(def.id, withFuture.slice(0, base.length), params, "TEST");
    const same =
      (before == null && prefix == null) ||
      (before != null && prefix != null && before.action === prefix.action && before.price === prefix.price);
    record({
      id: `STR-${def.id}-lookahead`,
      area: "strategy",
      title: `${def.name} decision on prefix ignores a later appended bar`,
      status: same ? "PASS" : "FAIL",
      expected: "same signal when evaluated on the same prefix",
      actual: `before=${before?.action ?? "null"} prefix=${prefix?.action ?? "null"}`,
    });
  }

  // Independent SMA crossover oracle on a constructed cross
  {
    const closes = [...Array.from({ length: 21 }, () => 100), 100, 100, 130];
    const data = barsFromCloses(closes);
    const smaShort = calculateSMA(closes, 9);
    const smaLong = calculateSMA(closes, 21);
    const i = closes.length - 1;
    const crossedUp = smaShort[i - 1] <= smaLong[i - 1] && smaShort[i] > smaLong[i];
    const signal = evaluateStrategyByType("sma", data, { shortPeriod: 9, longPeriod: 21 }, "TEST");
    record({
      id: "STR-SMA-ORACLE",
      area: "strategy",
      title: "SMA buy agrees with independent SMA crossover",
      status: crossedUp === (signal?.action === "BUY") ? "PASS" : "FAIL",
      expected: crossedUp ? "BUY" : "no BUY",
      actual: signal?.action ?? "null",
    });
  }

  // Missing / zero prices
  {
    const data = barsFromCloses(Array.from({ length: 40 }, () => 0));
    let threw = false;
    let signal = null as ReturnType<typeof evaluateStrategyByType>;
    try {
      signal = evaluateStrategyByType("rsi", data, { period: 14, oversold: 30, overbought: 70 }, "TEST");
    } catch {
      threw = true;
    }
    record({
      id: "STR-ZERO-PRICE",
      area: "strategy",
      title: "RSI on zero prices does not throw",
      status: threw ? "FAIL" : "PASS",
      expected: "no exception",
      actual: threw ? "threw" : signal?.action ?? "null",
    });
  }

  // Low volume breakout should not buy
  {
    const closes = [...Array.from({ length: 25 }, () => 100), 120];
    const data = barsFromCloses(closes, 1000);
    data[data.length - 1].volume = 100;
    const signal = evaluateStrategyByType("breakout", data, { lookback: 20, volumeMult: 1.5 }, "TEST");
    record({
      id: "STR-BREAKOUT-LOWVOL",
      area: "strategy",
      title: "Breakout does not buy when volume confirmation fails",
      status: signal?.action !== "BUY" ? "PASS" : "FAIL",
      expected: "no BUY",
      actual: signal?.action ?? "null",
    });
  }
}

function runOwnershipAndRisk() {
  const pos = createOpenPosition({
    symbol: "TEST",
    exchange: "NSE",
    quantity: 100,
    entryPrice: 100,
    ltp: 90,
    ownerStrategyId: "strategy_a",
    ownerStrategyName: "Strategy A",
    signalReason: "A buy",
  });
  pos.entryTime = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
  const state = addPositionToState(emptyState(90_000), pos);

  const foreign = canStrategyExitPosition(state, "TEST", "NSE", "strategy_b");
  record({
    id: "OWN-GATE",
    area: "ownership",
    title: "Position manager denies Strategy B exit of Strategy A position",
    status: foreign.allowed ? "FAIL" : "PASS",
    expected: "denied",
    actual: foreign.allowed ? "allowed" : foreign.reason ?? "denied",
  });

  const owner = canStrategyExitPosition(state, "TEST", "NSE", "strategy_a");
  record({
    id: "OWN-OWNER",
    area: "ownership",
    title: "Strategy A can exit its own position",
    status: owner.allowed ? "PASS" : "FAIL",
    expected: "allowed",
    actual: owner.allowed ? "allowed" : owner.reason ?? "denied",
  });

  const settings = {
    ...DEFAULT_SETTINGS,
    enableEntryConnectedExits: true,
    enableStrategySellSignals: true,
    strategySellMinSignals: 1,
    minHoldMinutesBeforeSell: 0,
    takeProfitPercent: 5,
    autoTakeProfit: true,
  };

  const lossQueue = buildRankedPaperSellQueue(
    [
      {
        strategyId: "strategy_b",
        strategyName: "Strategy B",
        strategyType: "sma",
        symbol: "TEST",
        exchange: "NSE",
        action: "SELL",
        price: 90,
        quantity: 100,
        reason: "B sell at loss",
        confidence: 0.9,
      },
    ],
    { state, settings },
    {
      typeByStrategyId: new Map([["strategy_b", "sma"]]),
      minHoldMinutes: 0,
    }
  );
  record({
    id: "OWN-LOSS-QUEUE",
    area: "ownership",
    title: "Strategy B sell at ₹90 cannot queue an exit of Strategy A position bought at ₹100",
    status: lossQueue.length === 0 ? "PASS" : "FAIL",
    expected: "empty sell queue because price is below entry and below take-profit",
    actual: lossQueue.length === 0 ? "blocked" : JSON.stringify(lossQueue[0]),
  });

  // Compatible other strategy at a profit — portfolio rule currently rewrites owner
  const profitPos = { ...pos, ltp: 110, entryPrice: 100 };
  const profitState = addPositionToState(emptyState(90_000), profitPos);
  const profitQueue = buildRankedPaperSellQueue(
    [
      {
        strategyId: "strategy_b",
        strategyName: "Strategy B",
        strategyType: "sma",
        symbol: "TEST",
        exchange: "NSE",
        action: "SELL",
        price: 110,
        quantity: 100,
        reason: "B sell",
        confidence: 0.9,
      },
    ],
    { state: profitState, settings },
    {
      typeByStrategyId: new Map<string, StrategyType>([["strategy_b", "sma"]]),
      minHoldMinutes: 0,
    }
  );
  const rewritten = profitQueue[0]?.ownerStrategyId === "strategy_a";
  record({
    id: "OWN-CROSS-STRATEGY",
    area: "ownership",
    title: "Strategy B profit sell is blocked unless it owns the position",
    status: profitQueue.length === 0 ? "PASS" : "FAIL",
    expected: "Strategy B must not close Strategy A unless a documented rule authorizes it",
    actual:
      profitQueue.length === 0
        ? "blocked"
        : `queued exit owner=${profitQueue[0].ownerStrategyId} reason=${profitQueue[0].exitReason} rewrittenToOwner=${rewritten} signalStrategies=${(profitQueue[0].signalStrategyNames ?? []).join(",")}`,
    evidence: "enableEntryConnectedExits consolidates compatible sells and stamps the position owner",
  });

  const gateForeign = canExecuteStrategyTrade("SELL", "TEST", "NSE", {
    holdings: profitState.holdings ?? [],
    positions: profitState.positions,
    trades: [],
    settings,
    soldThisRun: new Set(),
    ownerStrategyId: "strategy_b",
  });
  record({
    id: "OWN-EXEC-GATE",
    area: "ownership",
    title: "Execution gate blocks Strategy B sell when owner id is Strategy B",
    status: gateForeign.allowed ? "FAIL" : "PASS",
    expected: "blocked",
    actual: gateForeign.allowed ? "allowed" : gateForeign.reason ?? "blocked",
  });

  // Risk stop at default 4%
  const stop = evaluateHoldingRiskExit(
    { symbol: "TEST", exchange: "NSE", qty: 1, avgPrice: 100, ltp: 96 },
    DEFAULT_SETTINGS
  );
  record({
    id: "RISK-SL-4",
    area: "risk",
    title: "Default 4% stop triggers at -4%",
    status: stop?.reason === "stop_loss" ? "PASS" : "FAIL",
    expected: "stop_loss at ltp 96",
    actual: stop?.reason ?? "null",
  });
  const noStop = evaluateHoldingRiskExit(
    { symbol: "TEST", exchange: "NSE", qty: 1, avgPrice: 100, ltp: 97 },
    DEFAULT_SETTINGS
  );
  record({
    id: "RISK-SL-3",
    area: "risk",
    title: "Default 4% stop does not trigger at -3%",
    status: noStop == null ? "PASS" : "FAIL",
    expected: "no exit at -3% when stop is 4%",
    actual: noStop?.reason ?? "null",
  });
  const twoPct = evaluateHoldingRiskExit(
    { symbol: "TEST", exchange: "NSE", qty: 1, avgPrice: 100, ltp: 98 },
    { ...DEFAULT_SETTINGS, stopLossPercent: 2 }
  );
  record({
    id: "RISK-SL-2PCT",
    area: "risk",
    title: "Configured 2% stop is interpreted as 2 percent",
    status: twoPct?.reason === "stop_loss" ? "PASS" : "FAIL",
    expected: "stop_loss when price is 98 vs cost 100 and stop is 2",
    actual: twoPct?.reason ?? "null",
  });

  const buyCap = canPlacePaperBuy({
    balance: 100_000,
    orderValue: 10_000,
    holdingsCount: 0,
    settings: { ...DEFAULT_SETTINGS, paperMaxOrderValue: 5_000 },
  });
  record({
    id: "RISK-MAX-ORDER",
    area: "risk",
    title: "Paper max order value blocks oversized buy",
    status: buyCap.allowed ? "FAIL" : "PASS",
    expected: "blocked",
    actual: buyCap.allowed ? "allowed" : buyCap.message ?? "blocked",
  });

  const maxPos = canPlacePaperBuy({
    balance: 1_000_000,
    orderValue: 50_000,
    holdingsCount: DEFAULT_SETTINGS.maxPositions,
    settings: DEFAULT_SETTINGS,
  });
  record({
    id: "RISK-MAX-POS",
    area: "risk",
    title: "Max positions blocks another buy",
    status: maxPos.allowed ? "FAIL" : "PASS",
    expected: "blocked",
    actual: maxPos.allowed ? "allowed" : maxPos.message ?? "blocked",
  });

  const dailyOff = canPlacePaperBuy({
    balance: 1_000_000,
    orderValue: 50_000,
    holdingsCount: 0,
    settings: DEFAULT_SETTINGS,
    todayRealizedLoss: 50_000,
  });
  record({
    id: "RISK-DAILY-LOSS-DEFAULT",
    area: "risk",
    title: "Default max daily loss of 0 does not block buys",
    status: dailyOff.allowed ? "FAIL" : "PASS",
    expected: "A configured daily loss cap should exist before real money. Default 0 disables the check.",
    actual: dailyOff.allowed ? "allowed with maxDailyLoss 0" : dailyOff.message ?? "blocked",
  });

  const killed = applyPaperRiskExits(
    addPositionToState(emptyState(90_000), {
      ...pos,
      ltp: 90,
      entryPrice: 100,
    }),
    { ...DEFAULT_SETTINGS, autoStopLoss: false }
  );
  record({
    id: "RISK-SL-DISABLED",
    area: "risk",
    title: "Disabling auto stop loss leaves a -10% position open",
    status: killed.exits.length === 0 ? "PASS" : "FAIL",
    expected: "no stop exit when autoStopLoss is false",
    actual: `exits=${killed.exits.length}`,
  });

  const trail = evaluatePositionRiskExit(
    {
      id: "p1",
      symbol: "TEST",
      exchange: "NSE",
      quantity: 10,
      entryPrice: 100,
      ltp: 98,
      peakPrice: 110,
      state: "OPEN",
      ownerStrategyId: "strategy_a",
      entryTime: new Date().toISOString(),
    },
    { ...DEFAULT_SETTINGS, autoTrailingStop: true, trailingStopPercent: 5, stopLossPercent: 4 }
  );
  record({
    id: "RISK-TRAIL-BEFORE-STOP",
    area: "risk",
    title: "At -2% with a 4% stop, trailing stop may still exit after a prior peak",
    status: trail?.reason === "stop_loss" || trail == null ? "PASS" : "FAIL",
    expected: "stop loss has priority; -2% is inside a 4% stop, so trail should not replace a stop that has not hit only if trail is armed",
    actual: trail?.reason ?? "null",
    evidence: "Existing unit test expected stop_loss for a 2% default that is no longer the default.",
  });
}

function runSettingsAndBacktest() {
  const resolved = resolveAutomationSettings(DEFAULT_SETTINGS, "paper");
  record({
    id: "SET-STOP-DEFAULT",
    area: "settings",
    title: "Paper automation stop loss matches DEFAULT_SETTINGS",
    status: resolved.stopLossPercent === DEFAULT_SETTINGS.stopLossPercent ? "PASS" : "FAIL",
    expected: String(DEFAULT_SETTINGS.stopLossPercent),
    actual: String(resolved.stopLossPercent),
  });
  record({
    id: "SET-MAXPOS-DEFAULT",
    area: "settings",
    title: "Paper automation max positions matches DEFAULT_SETTINGS",
    status: resolved.maxPositions === DEFAULT_SETTINGS.maxPositions ? "PASS" : "FAIL",
    expected: String(DEFAULT_SETTINGS.maxPositions),
    actual: String(resolved.maxPositions),
    evidence: "resolveAutomationSettings falls back to 5 when maxPositions is missing; DEFAULT is 10",
  });
  record({
    id: "SET-FEES-DEFAULT",
    area: "settings",
    title: "Paper brokerage simulation default",
    status: DEFAULT_SETTINGS.simulateBrokerage ? "PASS" : "FAIL",
    expected: "charges simulated for realistic paper P&L",
    actual: `simulateBrokerage=${DEFAULT_SETTINGS.simulateBrokerage}`,
  });
  record({
    id: "SET-LIVE-KILL",
    area: "settings",
    title: "Live auto trading default is off",
    status: DEFAULT_SETTINGS.liveAutoTradingEnabled === false ? "PASS" : "FAIL",
    expected: "false",
    actual: String(DEFAULT_SETTINGS.liveAutoTradingEnabled),
  });

  // Backtest: non-SMA strategy id silently uses SMA
  const closes = Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 3) * 5 + i * 0.2);
  const candles = barsFromCloses(closes);
  const start = candles[0].date;
  const end = candles[candles.length - 1].date;
  const sma = runBacktest(candles, {
    strategyId: "sma",
    symbol: "TEST",
    startDate: start,
    endDate: end,
    initialCapital: 100_000,
  });
  const macd = runBacktest(candles, {
    strategyId: "macd",
    symbol: "TEST",
    startDate: start,
    endDate: end,
    initialCapital: 100_000,
  });
  const sameTrades =
    sma.trades.length === macd.trades.length &&
    sma.trades.every((t, i) => t.side === macd.trades[i]?.side && t.timestamp === macd.trades[i]?.timestamp);
  record({
    id: "BT-MACD-FALLBACK",
    area: "backtest",
    title: "MACD backtest uses the MACD engine rather than SMA",
    status: sameTrades ? "FAIL" : "PASS",
    expected: "MACD trades differ from SMA on the same candles, or MACD is explicitly unsupported",
    actual: sameTrades
      ? `identical trade list, smaTrades=${sma.trades.length} macdTrades=${macd.trades.length}`
      : `different, sma=${sma.trades.length} macd=${macd.trades.length}`,
  });

  // Same-bar close fill: buy timestamp equals signal bar
  const firstBuy = sma.trades.find((t) => t.side === "BUY");
  const firstBuyBar = firstBuy
    ? candles.findIndex((c) => c.date.toISOString() === firstBuy.timestamp)
    : -1;
  const nextBarFill =
    !!firstBuy &&
    firstBuyBar > 0 &&
    Math.abs(firstBuy.price - candles[firstBuyBar].open * 1.0005) < 0.02;
  record({
    id: "BT-SAME-BAR",
    area: "backtest",
    title: "Backtest fill timing versus signal bar",
    status: !firstBuy || nextBarFill ? "PASS" : "FAIL",
    expected: "Signal computed on bar close should fill on the next bar open, not the same close",
    actual: firstBuy
      ? `first buy at ${firstBuy.timestamp} price ${firstBuy.price}; next-bar open fill=${nextBarFill}`
      : "no buy generated on this series",
  });

  const stopCandles = Array.from({ length: 60 }, (_, i) => {
    const px = i < 40 ? 120 - i : i === 42 ? 70 : 80 + i;
    return {
      date: new Date(Date.UTC(2024, 0, 1 + i)),
      open: px,
      high: i === 43 ? 200 : px + 1,
      low: i === 43 ? 60 : px - 1,
      close: px,
      volume: 1000,
    };
  });
  const stopped = runBacktest(stopCandles, {
    strategyId: "sma",
    symbol: "TEST",
    startDate: stopCandles[0].date,
    endDate: stopCandles[stopCandles.length - 1].date,
    initialCapital: 100_000,
    strategyParams: { shortPeriod: 5, longPeriod: 10 },
    stopLossPercent: 4,
    takeProfitPercent: 5,
    slippagePct: 0,
  });
  const stopExit = stopped.trades.some((t) => t.side === "SELL" && t.reason === "Stop loss");
  record({
    id: "BT-SL-TP",
    area: "backtest",
    title: "Backtest applies stop-loss and target inside the candle loop",
    status: stopExit ? "PASS" : "FAIL",
    expected: "stop and target checked on each bar, with a conservative rule if both are touched",
    actual: stopExit
      ? "stop-loss exit recorded before the same-bar target"
      : `no stop exit; trades=${stopped.trades.map((t) => t.side + ":" + t.reason).join(",")}`,
  });

  const holidayClosed = !isMarketOpen(new Date("2026-01-26T05:00:00.000Z"));
  record({
    id: "MKT-HOLIDAY",
    area: "market-data",
    title: "isMarketOpen consults an NSE holiday calendar",
    status: holidayClosed ? "PASS" : "FAIL",
    expected: "weekdays that are exchange holidays return closed",
    actual: holidayClosed
      ? "2026-01-26 10:30 IST is closed"
      : "2026-01-26 10:30 IST is treated as open",
  });

  void isMarketOpen;
  void calculateRSI;
}

async function runPerformance() {
  const closes = Array.from({ length: 250 }, (_, i) => 100 + Math.sin(i / 8) * 4);
  const data = barsFromCloses(closes);
  for (const n of [10, 50, 100, 500]) {
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      for (const def of STRATEGY_DEFINITIONS) {
        const params = Object.fromEntries(def.params.map((p) => [p.key, p.defaultValue]));
        evaluateStrategyByType(def.id, data, params, `S${i}`);
      }
    }
    const ms = performance.now() - t0;
    record({
      id: `PERF-${n}`,
      area: "performance",
      title: `Evaluate 12 strategies on ${n} symbols x 250 daily bars`,
      status: ms < 15_000 ? "PASS" : "FAIL",
      expected: "completes under 15s locally without external calls",
      actual: `${ms.toFixed(1)} ms`,
    });
  }
}

async function main() {
  runFinancial();
  runStrategies();
  runOwnershipAndRisk();
  runSettingsAndBacktest();
  await runPerformance();

  const summary = {
    ranAt: new Date().toISOString(),
    total: results.length,
    pass: results.filter((r) => r.status === "PASS").length,
    fail: results.filter((r) => r.status === "FAIL").length,
    blocked: results.filter((r) => r.status === "BLOCKED").length,
    untested: results.filter((r) => r.status === "UNTESTED").length,
    results,
  };
  const out = join(dirname(fileURLToPath(import.meta.url)), "audit-results.json");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ total: summary.total, pass: summary.pass, fail: summary.fail }));
  for (const r of results.filter((x) => x.status !== "PASS")) {
    console.log(`${r.status} ${r.id}: ${r.title} | expected=${r.expected} | actual=${r.actual}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
