import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exchangeToDhanSegment } from "./instruments";
import { parseBrokerId, DEFAULT_LIVE_BROKER } from "@/lib/brokers/types";
import {
  dhanHoldingAvgPrice,
  dhanHoldingQty,
  dhanPositionAvgPrice,
  dhanRowLtp,
  parseDhanMarketfeedQuotes,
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

describe("parseDhanMarketfeedQuotes", () => {
  it("maps security ids to SYMBOL:EXCHANGE with day change", () => {
    const idToKey = new Map([
      ["NSE_EQ:1333", "HDFCBANK:NSE"],
      ["NSE_EQ:11536", "TCS:NSE"],
    ]);
    const quotes = parseDhanMarketfeedQuotes(
      {
        status: "success",
        data: {
          NSE_EQ: {
            "1333": {
              last_price: 1650,
              ohlc: { open: 1640, high: 1660, low: 1630, close: 1600 },
            },
            "11536": { last_price: 4000 },
          },
        },
      },
      idToKey
    );
    assert.equal(quotes.get("HDFCBANK:NSE")?.ltp, 1650);
    assert.ok(Math.abs((quotes.get("HDFCBANK:NSE")?.changePercent ?? 0) - 3.125) < 0.01);
    assert.equal(quotes.get("TCS:NSE")?.ltp, 4000);
  });
});
