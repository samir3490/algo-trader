import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildXlsx } from "./xlsx";
import { liveTradesExcelRows } from "./live-trades-excel";
import type { LiveTradeExportRow } from "./live-trades-excel";

const sell: LiveTradeExportRow = {
  id: "live-1",
  time: "2026-12-22T10:30:00+05:30",
  symbol: "ADANIENT",
  exchange: "NSE",
  side: "SELL",
  qty: 4,
  price: 2281,
  strategyName: "VWAP Reversion",
  displayStrategyName: "VWAP Reversion",
  displayStrategyNames: ["VWAP Reversion"],
  unknownStrategyCount: 0,
  entryPrice: 2267.7,
  netPnl: 53.2,
  orderId: "sell-1",
  status: "COMPLETE",
  fromHistory: true,
};

describe("live trades excel export", () => {
  it("writes the broker and the sell cost into the sheet", () => {
    const rows = liveTradesExcelRows([sell], "Dhan");
    assert.equal(rows[0]?.[1], "Broker");
    assert.equal(rows[1]?.[1], "Dhan");
    assert.equal(rows[1]?.[2], "ADANIENT");
    assert.equal(rows[1]?.[15], 2267.7);
    assert.equal(rows[1]?.[16], 53.2);
  });

  it("builds a zip workbook Excel can open", () => {
    const bytes = buildXlsx("Dhan trades", liveTradesExcelRows([sell], "Dhan"));
    assert.equal(bytes[0], 0x50);
    assert.equal(bytes[1], 0x4b);
    const text = new TextDecoder().decode(bytes);
    assert.match(text, /ADANIENT/);
    assert.match(text, /Dhan/);
  });
});
