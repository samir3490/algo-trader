import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyPostSellRebuyLocks,
  canExecuteStrategyTrade,
  extendCooldownFromSells,
} from "./portfolio-gate";
import { DEFAULT_SETTINGS } from "@/lib/firebase";
import type { PaperTrade } from "@/lib/firebase";
import { OWNER_MANUAL } from "@/lib/portfolio/types";

/** Restrictive settings — used only to assert optional gate behaviour. */
const strictSettings = {
  ...DEFAULT_SETTINGS,
  rebuyCooldownMinutes: 240,
  noSameDayRebuyAfterSell: true,
  maxRoundTripsPerSymbolPerDay: 1,
  minHoldMinutesBeforeSell: 60,
};

/** Simple paper mode — no day locks / cooldowns. */
const simpleSettings = {
  ...DEFAULT_SETTINGS,
  rebuyCooldownMinutes: 0,
  noSameDayRebuyAfterSell: false,
  maxRoundTripsPerSymbolPerDay: 0,
};
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

describe("canExecuteStrategyTrade", () => {
  it("blocks BUY when soldThisRun", () => {
    const sold = new Set(["SAIL:NSE"]);
    const r = canExecuteStrategyTrade("BUY", "SAIL", "NSE", {
      holdings: [],
      trades: [],
      settings: simpleSettings,
      soldThisRun: sold,
    });
    assert.equal(r.allowed, false);
    assert.match(r.reason ?? "", /Sold this scan/);
  });

  it("blocks BUY after losing same-day sell when same-day rebuy is on", () => {
    const trades: PaperTrade[] = [
      {
        id: "1",
        time: "x",
        symbol: "SAIL",
        exchange: "NSE",
        side: "SELL",
        qty: 1,
        price: 90,
        netPnl: -50,
        date: today,
        executedAt: new Date().toISOString(),
      },
    ];
    const r = canExecuteStrategyTrade("BUY", "SAIL", "NSE", {
      holdings: [],
      trades,
      settings: strictSettings,
      soldThisRun: new Set(),
    });
    assert.equal(r.allowed, false);
    assert.match(r.reason ?? "", /Sold today|loss/);
  });

  it("allows BUY after same-day sell in simple mode", () => {
    const trades: PaperTrade[] = [
      {
        id: "1",
        time: "x",
        symbol: "SAIL",
        exchange: "NSE",
        side: "SELL",
        qty: 1,
        price: 90,
        netPnl: -50,
        date: today,
        executedAt: new Date().toISOString(),
      },
    ];
    const r = canExecuteStrategyTrade("BUY", "SAIL", "NSE", {
      holdings: [],
      trades,
      settings: simpleSettings,
      soldThisRun: new Set(),
    });
    assert.equal(r.allowed, true);
  });

  it("blocks BUY when symbol locked for today and same-day rebuy is on", () => {
    const r = canExecuteStrategyTrade("BUY", "POLICYBAZAAR", "NSE", {
      holdings: [],
      trades: [],
      settings: strictSettings,
      soldThisRun: new Set(),
      symbolsLockedToday: { "POLICYBAZAAR:NSE": today },
    });
    assert.equal(r.allowed, false);
    assert.match(r.reason ?? "", /locked/);
  });

  it("blocks BUY when already holding", () => {
    const r = canExecuteStrategyTrade("BUY", "HINDALCO", "NSE", {
      holdings: [
        {
          symbol: "HINDALCO",
          exchange: "NSE",
          qty: 10,
          avgPrice: 700,
          ltp: 710,
        },
      ],
      trades: [],
      settings: simpleSettings,
      soldThisRun: new Set(),
    });
    assert.equal(r.allowed, false);
    assert.match(r.reason ?? "", /Already holding/);
  });

  it("blocks BUY when an open position exists even without a holdings row", () => {
    const r = canExecuteStrategyTrade("BUY", "HDFCLIFE", "NSE", {
      holdings: [],
      positions: [
        {
          id: "p1",
          symbol: "HDFCLIFE",
          exchange: "NSE",
          quantity: 14,
          entryPrice: 780,
          ltp: 790,
          state: "OPEN",
          ownerStrategyId: "macd-1",
          ownerStrategyName: "MACD",
          entryTime: "2026-08-07T04:00:00.000Z",
        },
      ],
      trades: [],
      settings: simpleSettings,
      ownerStrategyId: "rsi-1",
      soldThisRun: new Set(),
    });
    assert.equal(r.allowed, false);
    assert.match(r.reason ?? "", /Already holding/);
  });

  it("blocks same-day rebuy after sell when same-day rebuy is on", () => {
    const trades: PaperTrade[] = [
      {
        id: "1",
        time: "x",
        symbol: "HINDALCO",
        exchange: "NSE",
        side: "BUY",
        qty: 10,
        price: 700,
        date: today,
        executedAt: new Date(Date.now() - 3_600_000).toISOString(),
      },
      {
        id: "2",
        time: "y",
        symbol: "HINDALCO",
        exchange: "NSE",
        side: "SELL",
        qty: 10,
        price: 710,
        date: today,
        executedAt: new Date().toISOString(),
      },
    ];
    const r = canExecuteStrategyTrade("BUY", "HINDALCO", "NSE", {
      holdings: [],
      trades,
      settings: strictSettings,
      soldThisRun: new Set(),
    });
    assert.equal(r.allowed, false);
    assert.match(r.reason ?? "", /Sold today|rebuy|Already bought this symbol today/);
  });

  it("allows manual SELL on strategy-owned position", () => {
    const r = canExecuteStrategyTrade("SELL", "HINDALCO", "NSE", {
      holdings: [
        { symbol: "HINDALCO", exchange: "NSE", qty: 10, avgPrice: 700, ltp: 710 },
      ],
      positions: [
        {
          id: "p1",
          symbol: "HINDALCO",
          exchange: "NSE",
          quantity: 10,
          entryPrice: 700,
          ltp: 710,
          state: "OPEN",
          ownerStrategyId: "macd-1",
          ownerStrategyName: "MACD Crossover",
          entryTime: new Date().toISOString(),
        },
      ],
      trades: [],
      settings: simpleSettings,
      ownerStrategyId: OWNER_MANUAL,
      soldThisRun: new Set(),
    });
    assert.equal(r.allowed, true);
  });

  it("allows SELL when holding exists", () => {
    const r = canExecuteStrategyTrade("SELL", "TCS", "NSE", {
      holdings: [
        { symbol: "TCS", exchange: "NSE", qty: 1, avgPrice: 100, ltp: 105 },
      ],
      trades: [],
      settings: simpleSettings,
      soldThisRun: new Set(),
    });
    assert.equal(r.allowed, true);
  });

  it("blocks strategy SELL when bought this scan", () => {
    const entryTime = new Date().toISOString();
    const r = canExecuteStrategyTrade("SELL", "TCS", "NSE", {
      holdings: [
        { symbol: "TCS", exchange: "NSE", qty: 1, avgPrice: 100, ltp: 105 },
      ],
      positions: [
        {
          id: "p1",
          symbol: "TCS",
          exchange: "NSE",
          quantity: 1,
          entryPrice: 100,
          ltp: 105,
          state: "OPEN",
          ownerStrategyId: "macd-1",
          ownerStrategyName: "MACD",
          entryTime,
        },
      ],
      trades: [],
      settings: simpleSettings,
      soldThisRun: new Set(),
      boughtThisRun: new Set(["TCS:NSE"]),
      ownerStrategyId: "macd-1",
    });
    assert.equal(r.allowed, false);
    assert.match(r.reason ?? "", /Bought this scan/);
  });

  it("blocks strategy SELL within min hold from position entry", () => {
    const entryTime = new Date().toISOString();
    const r = canExecuteStrategyTrade("SELL", "TCS", "NSE", {
      holdings: [
        { symbol: "TCS", exchange: "NSE", qty: 1, avgPrice: 100, ltp: 105 },
      ],
      positions: [
        {
          id: "p1",
          symbol: "TCS",
          exchange: "NSE",
          quantity: 1,
          entryPrice: 100,
          ltp: 105,
          state: "OPEN",
          ownerStrategyId: "macd-1",
          ownerStrategyName: "MACD",
          entryTime,
        },
      ],
      trades: [],
      settings: { ...simpleSettings, minHoldMinutesBeforeSell: 60 },
      soldThisRun: new Set(),
      ownerStrategyId: "macd-1",
    });
    assert.equal(r.allowed, false);
    assert.match(r.reason ?? "", /Min hold/);
  });
});

describe("applyPostSellRebuyLocks", () => {
  it("locks symbol for today and sets cooldown after live-style sell", () => {
    const soldThisRun = new Set<string>();
    const symbolCooldownUntil: Record<string, number> = {};
    const locked = applyPostSellRebuyLocks({
      symbol: "BHARTIARTL",
      exchange: "NSE",
      soldThisRun,
      symbolCooldownUntil,
      symbolsLockedToday: {},
      cooldownMinutes: 240,
    });
    assert.equal(soldThisRun.has("BHARTIARTL:NSE"), true);
    assert.equal(locked["BHARTIARTL:NSE"], today);
    assert.ok((symbolCooldownUntil["BHARTIARTL:NSE"] ?? 0) > Date.now());

    const gate = canExecuteStrategyTrade("BUY", "BHARTIARTL", "NSE", {
      holdings: [],
      trades: [], // live-only sell: no paper trade history
      settings: strictSettings,
      soldThisRun: new Set(), // next scan
      symbolsLockedToday: locked,
      symbolCooldownUntil,
    });
    assert.equal(gate.allowed, false);
    assert.match(gate.reason ?? "", /locked|Cooldown/i);
  });

  it("blocks rebuy for one week after a sell two days ago", () => {
    const soldAt = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const trades: PaperTrade[] = [
      {
        id: "week-1",
        time: soldAt,
        executedAt: soldAt,
        symbol: "INFY",
        exchange: "NSE",
        side: "SELL",
        qty: 1,
        price: 1400,
        date: soldAt.slice(0, 10),
      },
    ];
    const weekSettings = {
      ...strictSettings,
      rebuyCooldownMinutes: 10080,
      noSameDayRebuyAfterSell: true,
    };
    const blocked = canExecuteStrategyTrade("BUY", "INFY", "NSE", {
      holdings: [],
      trades,
      settings: weekSettings,
      soldThisRun: new Set(),
    });
    assert.equal(blocked.allowed, false);
    assert.match(blocked.reason ?? "", /cooldown/i);

    const symbolCooldownUntil: Record<string, number> = {};
    extendCooldownFromSells(trades, symbolCooldownUntil, 10080);
    assert.ok((symbolCooldownUntil["INFY:NSE"] ?? 0) > Date.now());
  });

  it("skips day lock when cooldown minutes are zero", () => {
    const locked = applyPostSellRebuyLocks({
      symbol: "DRREDDY",
      soldThisRun: new Set(),
      symbolCooldownUntil: {},
      symbolsLockedToday: {},
      cooldownMinutes: 0,
    });
    assert.deepEqual(locked, {});
  });
});
