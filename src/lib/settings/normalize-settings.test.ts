import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS } from "@/lib/firebase";
import {
  effectivePositionSizingMode,
  normalizeAppSettings,
  resolvePaperBuyNotional,
  SIMPLE_PAPER_MAX_POSITIONS,
  SIMPLE_PAPER_ORDER_NOTIONAL,
} from "./normalize-settings";

describe("normalizeAppSettings", () => {
  it("bakes Fixed ₹1L rule into paperOrderNotional then retires the toggle", () => {
    const out = normalizeAppSettings({
      ...DEFAULT_SETTINGS,
      ruleFixedNotional1L: true,
      positionSizingMode: "atr_risk",
      paperOrderNotional: 500_000,
      paperMaxOrderValue: 500_000,
    });
    assert.equal(out.positionSizingMode, "notional");
    assert.equal(out.paperOrderNotional, SIMPLE_PAPER_ORDER_NOTIONAL);
    assert.equal(out.ruleFixedNotional1L, false);
  });

  it("honors custom notional without a rule toggle", () => {
    const out = normalizeAppSettings({
      ...DEFAULT_SETTINGS,
      ruleFixedNotional1L: false,
      positionSizingMode: "portfolio_pct",
      paperOrderNotional: 50_000,
      paperMaxOrderValue: 500_000,
      paperMinOrderValue: 10_000,
    });
    assert.equal(out.positionSizingMode, "portfolio_pct");
    assert.equal(out.paperOrderNotional, 50_000);
    assert.equal(out.paperMinOrderValue, 10_000);
    assert.equal(resolvePaperBuyNotional(out), 50_000);
    assert.equal(effectivePositionSizingMode(out), "portfolio_pct");
  });

  it("defaults paper max per trade to 5 lakh when missing", () => {
    const out = normalizeAppSettings({
      ...DEFAULT_SETTINGS,
      paperMaxOrderValue: 0,
    });
    assert.equal(out.paperMaxOrderValue, 500_000);
  });

  it("bakes basic exits rule into editable stop/trail fields then retires toggle", () => {
    const out = normalizeAppSettings({
      ...DEFAULT_SETTINGS,
      ruleBasicExits2and5: true,
      ruleClearRebuyLocks: true,
      rebuyCooldownMinutes: 240,
      noSameDayRebuyAfterSell: true,
      ruleMaxPositions25: true,
      ruleStrategySellsOff: true,
      autoTakeProfit: false,
      autoTrailingStop: true,
      enableStrategySellSignals: true,
      maxRoundTripsPerSymbolPerDay: 1,
      maxPositions: 5,
    });
    assert.equal(out.autoStopLoss, true);
    assert.equal(out.autoTakeProfit, true);
    assert.equal(out.stopLossPercent, 4);
    assert.equal(out.takeProfitPercent, 5);
    assert.equal(out.autoTrailingStop, true);
    assert.equal(out.trailingStopPercent, 2);
    assert.equal(out.trailingStopAfterTargetPercent, 2);
    assert.equal(out.enableStrategySellSignals, false);
    // Minutes stay stored; paper gate zeros them when clear-locks is on.
    assert.equal(out.rebuyCooldownMinutes, 10080);
    assert.equal(out.noSameDayRebuyAfterSell, false);
    assert.equal(out.maxRoundTripsPerSymbolPerDay, 1);
    assert.equal(out.maxPositions, SIMPLE_PAPER_MAX_POSITIONS);
    assert.equal(out.ruleBasicExits2and5, false);
    assert.equal(out.ruleMaxPositions25, false);
  });

  it("migrates legacy clear-locks + zero cooldown to anti-churn gates", () => {
    const out = normalizeAppSettings({
      ...DEFAULT_SETTINGS,
      ruleClearRebuyLocks: true,
      rebuyCooldownMinutes: 0,
      noSameDayRebuyAfterSell: false,
      maxRoundTripsPerSymbolPerDay: 0,
      ruleMaxPositions25: true,
      maxPositions: 25,
    });
    assert.equal(out.ruleClearRebuyLocks, false);
    assert.equal(out.rebuyCooldownMinutes, 10080);
    assert.equal(out.noSameDayRebuyAfterSell, true);
    assert.equal(out.maxRoundTripsPerSymbolPerDay, 1);
    assert.equal(out.maxPositions, SIMPLE_PAPER_MAX_POSITIONS);
  });

  it("preserves custom exits when former basic-exits toggle is already off", () => {
    const out = normalizeAppSettings({
      ...DEFAULT_SETTINGS,
      ruleBasicExits2and5: false,
      ruleStrategySellsOff: false,
      ruleClearRebuyLocks: false,
      ruleMaxPositions25: false,
      autoStopLoss: false,
      autoTakeProfit: true,
      stopLossPercent: 3,
      takeProfitPercent: 8,
      enableStrategySellSignals: true,
      rebuyCooldownMinutes: 120,
      noSameDayRebuyAfterSell: false,
      maxPositions: 8,
      minBuySignals: 2,
    });
    assert.equal(out.autoStopLoss, false);
    assert.equal(out.stopLossPercent, 3);
    assert.equal(out.takeProfitPercent, 8);
    assert.equal(out.enableStrategySellSignals, true);
    assert.equal(out.rebuyCooldownMinutes, 10080);
    // Clear-locks off ⇒ same-day ban always on (single shared gate).
    assert.equal(out.noSameDayRebuyAfterSell, true);
    assert.equal(out.maxPositions, 8);
    assert.equal(out.minBuySignals, 2);
  });

  it("raises the previous 4-hour rebuy default to one week", () => {
    const out = normalizeAppSettings({
      ...DEFAULT_SETTINGS,
      rebuyCooldownMinutes: 240,
    });
    assert.equal(out.rebuyCooldownMinutes, 10080);
  });

  it("keeps a rebuy cooldown longer than one week", () => {
    const out = normalizeAppSettings({
      ...DEFAULT_SETTINGS,
      rebuyCooldownMinutes: 20160,
    });
    assert.equal(out.rebuyCooldownMinutes, 20160);
  });

  it("exports effectivePositionSizingMode helper", () => {
    assert.equal(effectivePositionSizingMode({}), "notional");
    assert.equal(
      effectivePositionSizingMode({ positionSizingMode: "atr_risk" }),
      "atr_risk"
    );
  });
});
