import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { PaperTrade, PaperTradingState } from "@/lib/firebase";
import { computeZerodhaCharges } from "@/lib/brokerage/zerodha-charges";
import { computePnlBreakdown } from "@/lib/portfolio/compute-portfolio";
import {
  paperChargeAdjustmentTotal,
  reconcileHistoricalPaperCharges,
} from "./historical-charge-reconciliation";

const buyCharges = computeZerodhaCharges({
  side: "BUY",
  qty: 100,
  price: 100,
  product: "CNC",
}).total;

function buyTrade(): PaperTrade {
  return {
    id: "b1",
    time: "t",
    executedAt: "2026-01-02T04:00:00.000Z",
    symbol: "TEST",
    exchange: "NSE",
    side: "BUY",
    qty: 100,
    price: 100,
    product: "CNC",
  };
}

function grossState(): PaperTradingState {
  return {
    balance: 990_000,
    holdings: [],
    positions: [],
    trades: [buyTrade()],
  };
}

describe("historical paper charge reconciliation", () => {
  it("posts an adjusting entry and leaves the fill unchanged", () => {
    assert.equal(buyCharges, 11.92);
    const before = grossState();
    const result = reconcileHistoricalPaperCharges(before, 1_000_000, new Date("2026-12-24T00:00:00.000Z"));
    assert.equal(result.status, "applied");
    assert.equal(result.state.balance, 989_988.08);
    assert.equal(result.state.trades[0]?.price, 100);
    assert.equal(result.state.trades[0]?.charges, undefined);
    assert.equal(result.state.chargeAdjustments?.[0]?.charges, 11.92);
    assert.equal(result.state.chargeAdjustments?.[0]?.cashBefore, 990_000);

    const again = reconcileHistoricalPaperCharges(result.state, 1_000_000);
    assert.equal(again.changed, false);
    assert.equal(again.state.balance, 989_988.08);
  });

  it("does not deduct charges twice when cash is already net", () => {
    const state: PaperTradingState = {
      balance: 989_988.08,
      holdings: [],
      positions: [],
      trades: [buyTrade()],
    };
    const result = reconcileHistoricalPaperCharges(state, 1_000_000);
    assert.equal(result.status, "already_net");
    assert.equal(result.state.balance, 989_988.08);
    assert.equal(result.state.chargeAdjustments, undefined);
  });

  it("leaves cash unchanged when the book matches neither reconstruction", () => {
    const state = { ...grossState(), balance: 500_000 };
    const result = reconcileHistoricalPaperCharges(state, 1_000_000);
    assert.equal(result.status, "unresolved");
    assert.equal(result.state.balance, 500_000);
    assert.equal(result.state.chargeReconciliationV1, undefined);
  });

  it("does not let a gross FIFO repair undo a posted charge adjustment", () => {
    const reconciled = reconcileHistoricalPaperCharges(grossState(), 1_000_000).state;
    const breakdown = computePnlBreakdown(
      reconciled.trades,
      [{ symbol: "TEST", exchange: "NSE", qty: 100, avgPrice: 100, ltp: 100 }],
      reconciled.balance,
      1_000_000,
      { chargeAdjustmentTotal: paperChargeAdjustmentTotal(reconciled) }
    );
    assert.equal(breakdown.cashRepaired, false);
    assert.equal(breakdown.portfolio.balance, 989_988.08);
  });
});
