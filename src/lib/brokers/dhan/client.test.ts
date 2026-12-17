import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exchangeToDhanSegment } from "./instruments";
import { parseBrokerId, DEFAULT_LIVE_BROKER } from "@/lib/brokers/types";
import {
  dhanHoldingAvgPrice,
  dhanHoldingQty,
  dhanPositionAvgPrice,
  dhanRowLtp,
} from "./client";

describe("broker id", () => {
  it("defaults to zerodha", () => {
    assert.equal(DEFAULT_LIVE_BROKER, "zerodha");
    assert.equal(parseBrokerId(undefined), "zerodha");
    assert.equal(parseBrokerId("DHAN"), "dhan");
  });
});

describe("dhan exchange segment", () => {
  it("maps NSE/BSE equity", () => {
    assert.equal(exchangeToDhanSegment("NSE"), "NSE_EQ");
    assert.equal(exchangeToDhanSegment("BSE"), "BSE_EQ");
    assert.equal(exchangeToDhanSegment(undefined), "NSE_EQ");
  });
});

describe("dhan holding qty / avg / ltp mapping", () => {
  it("prefers dpQty+t1Qty over availableQty", () => {
    assert.equal(
      dhanHoldingQty({
        availableQty: 1,
        dpQty: 8,
        t1Qty: 2,
        totalQty: 10,
        avgCostPrice: 500,
      }),
      10
    );
  });

  it("falls back to totalQty then availableQty", () => {
    assert.equal(dhanHoldingQty({ totalQty: 7, availableQty: 1 }), 7);
    assert.equal(dhanHoldingQty({ availableQty: 3 }), 3);
  });

  it("reads avgCostPrice and does not invent LTP from avg", () => {
    const row = { avgCostPrice: 512.5, availableQty: 2 };
    assert.equal(dhanHoldingAvgPrice(row), 512.5);
    assert.equal(dhanRowLtp(row), 0);
  });

  it("prefers buyAvg for positions", () => {
    assert.equal(
      dhanPositionAvgPrice({ buyAvg: 100, costPrice: 0 }),
      100
    );
  });
});
