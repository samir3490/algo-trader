import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  inferRatioFromPriceGap,
  inferRatioFromBrokerVsStored,
  isSuspiciousCaGap,
  buildGapAction,
  dayChangePercent,
} from "./detect";
import {
  adjustHoldingForRatio,
  adjustPositionForRatio,
  adjustPeakMapForRatio,
  applyCorporateActionsToPaperState,
} from "./adjust";
import { calendarActionsForSymbols } from "./calendar";
import {
  evaluateStopLossExit,
  evaluatePositionRiskExit,
  shouldSuppressExitForCaGap,
} from "@/lib/risk/paper-risk-guard";
import { DEFAULT_SETTINGS } from "@/lib/firebase";
import type { PaperPosition } from "@/lib/portfolio/types";

const baseSettings = { ...DEFAULT_SETTINGS };

function pos(partial: Partial<PaperPosition>): PaperPosition {
  return {
    id: "p1",
    symbol: "TECHM",
    exchange: "NSE",
    quantity: 10,
    entryPrice: 1500,
    ltp: 1480,
    peakPrice: 1550,
    entryTime: "2026-11-01T04:00:00.000Z",
    ownerStrategyId: "s1",
    ownerStrategyName: "Test",
    state: "OPEN",
    product: "CNC",
    ...partial,
  };
}

describe("corporate action detect", () => {
  it("flags −50% day move as suspicious CA gap", () => {
    assert.equal(isSuspiciousCaGap(1500, 750), true);
    assert.ok(Math.abs(dayChangePercent(1500, 750) - -50) < 0.01);
    assert.equal(isSuspiciousCaGap(100, 95), false);
  });

  it("infers ×2 from TECHM-style bonus/split price gap", () => {
    assert.equal(inferRatioFromPriceGap(1500, 750), 2);
    assert.equal(inferRatioFromPriceGap(100, 97), null);
  });

  it("infers ×2 from broker qty/avg vs stored", () => {
    assert.equal(
      inferRatioFromBrokerVsStored({
        storedQty: 10,
        storedAvg: 1500,
        brokerQty: 20,
        brokerAvg: 750,
      }),
      2
    );
  });

  it("builds gap action for TECHM", () => {
    const a = buildGapAction({
      symbol: "techm",
      previousClose: 1520,
      ltp: 760,
      now: new Date("2026-12-02T05:00:00.000Z"),
    });
    assert.equal(a?.ratio, 2);
    assert.equal(a?.symbol, "TECHM");
    assert.equal(a?.source, "price_gap");
  });
});

describe("corporate action adjust", () => {
  it("doubles qty and halves cost/peak for ×2 bonus", () => {
    const holding = adjustHoldingForRatio(
      { symbol: "TECHM", exchange: "NSE", qty: 10, avgPrice: 1500, ltp: 760 },
      2
    );
    assert.equal(holding.qty, 20);
    assert.equal(holding.avgPrice, 750);
    assert.equal(holding.ltp, 760);

    const position = adjustPositionForRatio(
      pos({ quantity: 10, entryPrice: 1500, peakPrice: 1600, ltp: 760 }),
      2
    );
    assert.equal(position.quantity, 20);
    assert.equal(position.entryPrice, 750);
    assert.equal(position.peakPrice, 800);
    assert.equal(position.ltp, 760);
  });

  it("adjusts live peak map", () => {
    const { peaks, changed } = adjustPeakMapForRatio(
      { TECHM: 1600, INFY: 1500 },
      "TECHM",
      2
    );
    assert.equal(changed, true);
    assert.equal(peaks.TECHM, 800);
    assert.equal(peaks.INFY, 1500);
  });

  it("applies pending CA to paper state once", () => {
    const { state, applied } = applyCorporateActionsToPaperState(
      {
        balance: 1_000_000,
        holdings: [
          {
            symbol: "TECHM",
            exchange: "NSE",
            qty: 10,
            avgPrice: 1500,
            ltp: 760,
          },
        ],
        positions: [
          pos({ quantity: 10, entryPrice: 1500, peakPrice: 1600, ltp: 760 }),
        ],
        trades: [],
      },
      [
        {
          symbol: "TECHM",
          exchange: "NSE",
          type: "bonus",
          ratio: 2,
          effectiveDateIST: "2026-11-30",
          source: "calendar",
          detectedAt: new Date().toISOString(),
        },
      ]
    );
    assert.equal(applied.length, 1);
    assert.equal(state.holdings[0].qty, 20);
    assert.equal(state.holdings[0].avgPrice, 750);
    assert.equal(state.positions?.[0].quantity, 20);
    assert.equal(state.positions?.[0].entryPrice, 750);
  });
});

describe("calendar", () => {
  it("returns TECHM 1:1 bonus around Dec 2026", () => {
    const rows = calendarActionsForSymbols(["TECHM"], {
      now: new Date("2026-12-02T06:00:00.000Z"),
    });
    assert.ok(rows.some((r) => r.symbol === "TECHM" && r.ratio === 2));
  });
});

describe("CA gap guard on risk exits", () => {
  it("suppresses stop-loss on −50% day gap", () => {
    assert.equal(
      shouldSuppressExitForCaGap({ dayChangePercent: -50, caGapGuard: true }),
      true
    );

    const unadjusted = pos({ entryPrice: 1500, ltp: 750, peakPrice: 1600 });
    const withoutGuard = evaluateStopLossExit(unadjusted, baseSettings);
    assert.equal(withoutGuard?.reason, "stop_loss");

    const withGuard = evaluateStopLossExit(unadjusted, baseSettings, {
      dayChangePercent: -50,
      caGapGuard: true,
    });
    assert.equal(withGuard, null);
  });

  it("suppresses trailing stop on CA gap with stale peak", () => {
    const trailing = pos({
      entryPrice: 750,
      ltp: 740,
      peakPrice: 1600,
    });
    const hit = evaluatePositionRiskExit(trailing, baseSettings, new Date(), {
      dayChangePercent: -50,
      caGapGuard: true,
    });
    assert.equal(hit, null);
  });

  it("still stops on real −3% loss without CA gap", () => {
    const p = pos({ entryPrice: 100, ltp: 97, peakPrice: 101 });
    const sig = evaluateStopLossExit(p, { ...baseSettings, stopLossPercent: 2 }, {
      dayChangePercent: -2,
      caGapGuard: true,
    });
    assert.equal(sig?.reason, "stop_loss");
  });
});
