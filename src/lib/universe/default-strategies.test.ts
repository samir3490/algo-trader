import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildNifty50UniverseStrategies,
  widenScannerToNseEq,
} from "./default-strategies";
import { STRATEGY_DEFINITIONS } from "@/lib/strategies/definitions";
import { NIFTY50_SYMBOLS, TOP100_SYMBOLS } from "@/lib/universe/symbol-lists";
import { resolveStrategyScanSymbols } from "@/lib/universe/scan-expand";

describe("buildNifty50UniverseStrategies", () => {
  it("creates one NSE EQ universe instance per strategy type", () => {
    const items = buildNifty50UniverseStrategies();
    assert.equal(items.length, STRATEGY_DEFINITIONS.length);
    assert.equal(items[0].universe, "nse");
    assert.ok(items.every((s) => s.status === "running"));
    assert.ok(items.every((s) => !s.universeTopN));
    assert.ok(
      resolveStrategyScanSymbols({
        id: items[0].id,
        name: items[0].name,
        symbol: items[0].symbol,
        exchange: "NSE",
        timeframe: "Day",
        mode: "paper",
        status: "running",
        params: {},
        universe: "nse",
        symbols: items[0].symbols,
      }).length > 2000
    );
  });

  it("widens an existing Top 100 scanner to the NSE EQ list", () => {
    const widened = widenScannerToNseEq({
      symbol: "RELIANCE",
      universe: "top100",
      symbols: [...TOP100_SYMBOLS],
    });
    assert.equal(widened.universe, "nse");
    assert.equal(
      resolveStrategyScanSymbols({
        id: "t",
        name: "SMA",
        symbol: widened.symbol,
        exchange: "NSE",
        timeframe: "Day",
        mode: "live",
        status: "running",
        params: {},
        universe: "nse",
        symbols: widened.symbols,
      }).length > 2000,
      true
    );
  });

  it("widens an existing Nifty 50 scanner to the NSE EQ list", () => {
    const widened = widenScannerToNseEq({
      symbol: "RELIANCE",
      universe: "nifty50",
      symbols: [...NIFTY50_SYMBOLS],
    });
    assert.equal(widened.universe, "nse");
  });
});
