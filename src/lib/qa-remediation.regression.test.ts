import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { executePortfolioDecision } from "@/lib/portfolio/order-engine";
import { buildRankedPaperSellQueue } from "@/lib/portfolio/portfolio-manager";
import { addPositionToState, createOpenPosition } from "@/lib/portfolio/position-manager";
import { DEFAULT_SETTINGS } from "@/lib/firebase";
import type { PaperTradingState } from "@/lib/firebase";
import { isMarketOpen } from "@/lib/utils";
import { isNseEquityHoliday } from "@/lib/market-data/nse-holidays";
import { runBacktest } from "@/lib/backtest/engine";
import { isExecutableQuoteSource } from "@/lib/market-data/resolve-execution-price";
import type { OHLC } from "@/types";

function empty(balance = 100_000): PaperTradingState {
  return { balance, holdings: [], positions: [], trades: [] };
}

describe("QA remediation regressions", () => {
  it("BUG-001 partial sell leaves the remaining quantity", () => {
    const bought = executePortfolioDecision(
      empty(),
      {
        action: "BUY",
        symbol: "TEST",
        exchange: "NSE",
        ownerStrategyId: "strategy_a",
        ownerStrategyName: "A",
        price: 100,
        quantity: 100,
        signalReason: "buy",
      },
      { simulateBrokerage: false, product: "CNC" }
    );
    const pos = bought.state.positions?.[0];
    assert.ok(pos);
    const sold = executePortfolioDecision(
      bought.state,
      {
        action: "SELL",
        symbol: "TEST",
        exchange: "NSE",
        ownerStrategyId: "strategy_a",
        ownerStrategyName: "A",
        price: 110,
        quantity: 40,
        signalReason: "partial",
        exitReason: "OWNER_STRATEGY_EXIT",
        positionId: pos.id,
      },
      { simulateBrokerage: false, product: "CNC" }
    );
    assert.equal(sold.executed, true);
    assert.equal(sold.executedQty, 40);
    assert.equal(sold.trade?.netPnl, 400);
    const open = sold.state.positions?.find((p) => p.quantity > 0);
    assert.equal(open?.quantity, 60);
    assert.equal(open?.state, "PARTIAL_EXIT");
    assert.equal(sold.state.balance, 94_400);
  });

  it("BUG-002 and BUG-003 foreign strategy cannot close the owner position", () => {
    const pos = createOpenPosition({
      symbol: "TEST",
      exchange: "NSE",
      quantity: 100,
      entryPrice: 100,
      ltp: 90,
      ownerStrategyId: "strategy_a",
      ownerStrategyName: "Strategy A",
      signalReason: "buy",
    });
    pos.entryTime = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    const state = addPositionToState(empty(90_000), pos);
    const settings = {
      ...DEFAULT_SETTINGS,
      enableEntryConnectedExits: true,
      strategySellMinSignals: 1,
      minHoldMinutesBeforeSell: 0,
      takeProfitPercent: 0,
    };
    const queue = buildRankedPaperSellQueue(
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
          reason: "foreign sell",
          confidence: 0.9,
        },
      ],
      { state, settings },
      { typeByStrategyId: new Map([["strategy_b", "sma"]]), minHoldMinutes: 0 }
    );
    assert.equal(queue.length, 0);

    const denied = executePortfolioDecision(
      state,
      {
        action: "SELL",
        symbol: "TEST",
        exchange: "NSE",
        ownerStrategyId: "strategy_b",
        ownerStrategyName: "Strategy B",
        price: 90,
        quantity: 100,
        signalReason: "foreign",
        exitReason: "OWNER_STRATEGY_EXIT",
        positionId: pos.id,
      },
      { simulateBrokerage: false }
    );
    assert.equal(denied.executed, false);
  });

  it("BUG-010 Republic Day 2026 is closed during cash hours", () => {
    const holiday = new Date("2026-01-26T05:00:00.000Z"); // 10:30 IST
    assert.equal(isNseEquityHoliday(holiday), true);
    assert.equal(isMarketOpen(holiday), false);
    const session = new Date("2026-01-27T05:00:00.000Z"); // Tuesday 10:30 IST
    assert.equal(isMarketOpen(session), true);
  });

  it("BUG-004 delayed Yahoo quotes are not executable", () => {
    assert.equal(isExecutableQuoteSource("yahoo"), false);
    assert.equal(isExecutableQuoteSource("dhan"), true);
    assert.equal(isExecutableQuoteSource("zerodha"), true);
    assert.equal(isExecutableQuoteSource(undefined), false);
  });

  it("BUG-006 and BUG-011 defaults simulate charges and cap daily loss", () => {
    assert.equal(DEFAULT_SETTINGS.simulateBrokerage, true);
    assert.equal(DEFAULT_SETTINGS.maxDailyLoss, 50_000);
  });

  it("BUG-007 and BUG-008 backtest uses the named strategy and next-bar fill", () => {
    const candles: OHLC[] = [];
    for (let i = 0; i < 80; i++) {
      const price = i < 40 ? 120 - i : 80 + i;
      candles.push({
        date: new Date(Date.UTC(2024, 0, 1 + i)),
        open: price,
        high: price + 1,
        low: price - 1,
        close: price,
        volume: 10_000,
      });
    }
    const params = {
      symbol: "TEST",
      startDate: candles[0].date,
      endDate: candles[candles.length - 1].date,
      initialCapital: 100_000,
      slippagePct: 0,
      stopLossPercent: 50,
      takeProfitPercent: 80,
    };
    const sma = runBacktest(candles, {
      ...params,
      strategyId: "sma",
      strategyParams: { shortPeriod: 5, longPeriod: 10 },
    });
    const macd = runBacktest(candles, { ...params, strategyId: "macd" });
    const smaKey = sma.trades.map((t) => `${t.side}:${t.timestamp}`).join("|");
    const macdKey = macd.trades.map((t) => `${t.side}:${t.timestamp}`).join("|");
    assert.notEqual(smaKey, macdKey);
    const buy = sma.trades.find((t) => t.side === "BUY");
    assert.ok(buy, "SMA fixture must produce a buy so fill timing can be checked");
    const barIndex = candles.findIndex((c) => c.date.toISOString() === buy.timestamp);
    assert.ok(barIndex > 0);
    assert.equal(buy.price, candles[barIndex].open);
  });

  it("BUG-009 backtest stop fills before a same-bar target", () => {
    const candles: OHLC[] = [];
    let price = 100;
    for (let i = 0; i < 60; i++) {
      price = i < 40 ? 120 - i : i === 42 ? 70 : 80 + i;
      const low = i === 43 ? 60 : price - 1;
      const high = i === 43 ? 200 : price + 1;
      candles.push({
        date: new Date(Date.UTC(2024, 0, 1 + i)),
        open: price,
        high,
        low,
        close: price,
        volume: 1000,
      });
    }
    const result = runBacktest(candles, {
      strategyId: "sma",
      symbol: "TEST",
      startDate: candles[0].date,
      endDate: candles[candles.length - 1].date,
      initialCapital: 100_000,
      strategyParams: { shortPeriod: 5, longPeriod: 10 },
      stopLossPercent: 4,
      takeProfitPercent: 5,
      slippagePct: 0,
    });
    const buy = result.trades.find((t) => t.side === "BUY");
    const sell = result.trades.find((t) => t.side === "SELL");
    assert.ok(buy);
    assert.ok(sell);
    assert.equal(sell.reason, "Stop loss");
    assert.ok(sell.price < buy.price);
  });

  it("BUG-017 a foreign strategy cannot add to another strategy lot", () => {
    const bought = executePortfolioDecision(
      empty(),
      {
        action: "BUY",
        symbol: "TEST",
        exchange: "NSE",
        ownerStrategyId: "strategy_a",
        ownerStrategyName: "A",
        price: 100,
        quantity: 10,
        signalReason: "buy",
      },
      { simulateBrokerage: false }
    );
    const added = executePortfolioDecision(
      bought.state,
      {
        action: "BUY",
        symbol: "TEST",
        exchange: "NSE",
        ownerStrategyId: "strategy_b",
        ownerStrategyName: "B",
        price: 100,
        quantity: 5,
        signalReason: "foreign add",
      },
      { simulateBrokerage: false }
    );
    assert.equal(added.executed, false);
    assert.equal(added.state.positions?.[0]?.quantity, 10);
  });

  it("BUG-001 a second partial exit stays partially exited", () => {
    const bought = executePortfolioDecision(
      empty(),
      {
        action: "BUY",
        symbol: "TEST",
        exchange: "NSE",
        ownerStrategyId: "strategy_a",
        ownerStrategyName: "A",
        price: 100,
        quantity: 100,
        signalReason: "buy",
      },
      { simulateBrokerage: false }
    );
    const first = executePortfolioDecision(
      bought.state,
      {
        action: "SELL",
        symbol: "TEST",
        exchange: "NSE",
        ownerStrategyId: "strategy_a",
        ownerStrategyName: "A",
        price: 110,
        quantity: 40,
        signalReason: "partial",
        exitReason: "OWNER_STRATEGY_EXIT",
        positionId: bought.state.positions?.[0]?.id,
      },
      { simulateBrokerage: false }
    );
    const second = executePortfolioDecision(
      first.state,
      {
        action: "SELL",
        symbol: "TEST",
        exchange: "NSE",
        ownerStrategyId: "strategy_a",
        ownerStrategyName: "A",
        price: 110,
        quantity: 10,
        signalReason: "partial again",
        exitReason: "OWNER_STRATEGY_EXIT",
        positionId: first.state.positions?.[0]?.id,
      },
      { simulateBrokerage: false }
    );
    assert.equal(second.executed, true);
    assert.equal(second.state.positions?.[0]?.quantity, 50);
    assert.equal(second.state.positions?.[0]?.state, "PARTIAL_EXIT");
  });

  it("BUG-010 Republic Day 2027 is closed and a 2027 session stays open", () => {
    assert.equal(isMarketOpen(new Date("2027-01-26T05:00:00.000Z")), false);
    assert.equal(isMarketOpen(new Date("2027-01-27T05:00:00.000Z")), true);
  });
});
