import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sanitizePaperTradingPayload } from "./firestore-sanitize";

describe("sanitizePaperTradingPayload", () => {
  it("strips undefined fields from trades and positions", () => {
    const out = sanitizePaperTradingPayload({
      balance: 1_000_000,
      holdings: [],
      positions: [
        {
          id: "p1",
          symbol: "TCS",
          exchange: "NSE",
          quantity: 10,
          entryPrice: 100,
          ltp: 101,
          ownerStrategyId: "s1",
          ownerStrategyName: undefined,
          state: "OPEN",
          entryTime: "2026-01-01T00:00:00.000Z",
          signalReason: undefined,
        },
      ],
      trades: [
        {
          id: "t1",
          time: "x",
          symbol: "TCS",
          exchange: "NSE",
          side: "BUY",
          qty: 10,
          price: 100,
          executedAt: undefined,
          strategyName: "MA",
          reason: undefined,
        },
      ],
    });

    assert.equal(out.balance, 1_000_000);
    assert.equal(out.trades.length, 1);
    assert.equal("executedAt" in out.trades[0], false);
    assert.equal("reason" in out.trades[0], false);
    assert.equal("ownerStrategyName" in out.positions[0], false);
  });

  it("replaces NaN balance with zero", () => {
    const out = sanitizePaperTradingPayload({
      balance: NaN,
      holdings: [],
      positions: [],
      trades: [],
    });
    assert.equal(out.balance, 0);
  });

  it("persists peakPrice for trailing stops", () => {
    const out = sanitizePaperTradingPayload({
      balance: 1_000_000,
      holdings: [],
      positions: [
        {
          id: "p1",
          symbol: "HCLTECH",
          exchange: "NSE",
          quantity: 10,
          entryPrice: 1360.5,
          ltp: 1541,
          peakPrice: 1591,
          ownerStrategyId: "s1",
          state: "OPEN",
          entryTime: "2026-01-01T00:00:00.000Z",
        },
      ],
      trades: [],
    });
    assert.equal(out.positions[0].peakPrice, 1591);
  });

  it("persists a historical charge adjustment without rewriting trades", () => {
    const out = sanitizePaperTradingPayload({
      balance: 989_988.08,
      holdings: [],
      positions: [],
      trades: [
        {
          id: "b1",
          time: "t",
          symbol: "TEST",
          exchange: "NSE",
          side: "BUY",
          qty: 100,
          price: 100,
        },
      ],
      chargeReconciliationV1: true,
      chargeReconciliationStatus: "applied",
      chargeAdjustments: [
        {
          id: "charge-recon-v1",
          time: "2026-12-24T00:00:00.000Z",
          reason: "Historical paper charges were not deducted from cash",
          charges: 11.92,
          cashBefore: 990_000,
          cashAfter: 989_988.08,
          tradeCount: 1,
          startingBalance: 1_000_000,
        },
      ],
    });
    assert.equal(out.chargeReconciliationV1, true);
    assert.equal(out.chargeAdjustments?.[0]?.charges, 11.92);
    assert.equal(out.trades[0]?.price, 100);
  });
});
