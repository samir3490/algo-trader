import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_SETTINGS } from "@/lib/firebase";
import {
  LIVE_RULE_CATALOG,
  PAPER_TO_LIVE_RULE,
  isLiveRuleOn,
} from "./live-rules";
import { PAPER_RULE_CATALOG, isPaperRuleOn } from "./paper-rules";
import { normalizeAppSettings } from "./normalize-settings";
import { resolveAutomationSettings } from "./automation-settings";

describe("live rules parity / regression", () => {
  it("catalog has master kill switch default off", () => {
    const master = LIVE_RULE_CATALOG.find((r) => r.key === "liveAutoTradingEnabled");
    assert.ok(master);
    assert.equal(master!.defaultOn, false);
    assert.equal(isLiveRuleOn(DEFAULT_SETTINGS, "liveAutoTradingEnabled"), false);
  });

  it("copies mirrored paper rules with the same defaultOn (clear-rebuy is Rules-only)", () => {
    assert.equal(PAPER_TO_LIVE_RULE.ruleClearRebuyLocks, undefined);
    assert.equal(
      LIVE_RULE_CATALOG.some((r) => r.key === ("liveRuleClearRebuyLocks" as never)),
      false
    );
    for (const paper of PAPER_RULE_CATALOG) {
      const liveKey = PAPER_TO_LIVE_RULE[paper.key];
      if (!liveKey) continue;
      const live = LIVE_RULE_CATALOG.find((r) => r.key === liveKey);
      assert.ok(live, `missing live rule for ${paper.key}`);
      assert.equal(
        live!.defaultOn,
        paper.defaultOn,
        `${paper.key} → ${liveKey} default mismatch`
      );
      assert.equal(
        isLiveRuleOn(DEFAULT_SETTINGS, liveKey),
        isPaperRuleOn(DEFAULT_SETTINGS, paper.key),
        `${paper.key} DEFAULT_SETTINGS mismatch`
      );
    }
  });

  it("defaults enable capital limits; numeric knobs are fields not toggles", () => {
    assert.equal(isLiveRuleOn(DEFAULT_SETTINGS, "liveRuleEnforceCapitalLimits"), true);
    assert.equal(isLiveRuleOn(DEFAULT_SETTINGS, "liveRulePreferStrongSectors"), true);
    const liveKeys = LIVE_RULE_CATALOG.map((r) => r.key as string);
    assert.equal(liveKeys.includes("liveRuleBasicExits2and5"), false);
    assert.equal(liveKeys.includes("liveRuleFixedOrderNotional"), false);
  });

  it("normalize bakes live basic-exits toggle into live stop fields once", () => {
    const before = {
      ...DEFAULT_SETTINGS,
      ruleBasicExits2and5: false,
      stopLossPercent: 9,
      takeProfitPercent: 20,
      liveRuleBasicExits2and5: true,
      liveRuleMaxPositions10: true,
      liveMirrorPaperAutomation: false,
    };
    const after = normalizeAppSettings(before);
    assert.equal(after.stopLossPercent, 9);
    assert.equal(after.takeProfitPercent, 20);
    assert.equal(after.liveStopLossPercent, 4);
    assert.equal(after.liveTakeProfitPercent, 5);
    assert.equal(after.liveMaxPositions, 10);
    assert.equal(after.liveRuleBasicExits2and5, false);
    assert.equal(after.liveMirrorPaperAutomation, false);
  });

  it("live automation stays independent when mirror is off", () => {
    const s = {
      ...DEFAULT_SETTINGS,
      liveMirrorPaperAutomation: false,
      stopLossPercent: 2,
      liveStopLossPercent: 7,
      liveMaxPositions: 3,
    };
    const live = resolveAutomationSettings(s, "live");
    const paper = resolveAutomationSettings(s, "paper");
    assert.equal(paper.stopLossPercent, 2);
    assert.equal(live.stopLossPercent, 7);
    assert.equal(live.maxPositions, 3);
  });

  it("live rule keys do not overlap paper rule keys", () => {
    const paperKeys = new Set(PAPER_RULE_CATALOG.map((r) => r.key));
    for (const r of LIVE_RULE_CATALOG) {
      assert.equal(paperKeys.has(r.key as never), false, r.key);
    }
  });

  it("DEFAULT_SETTINGS includes live capital defaults", () => {
    assert.equal(DEFAULT_SETTINGS.liveOrderNotional, 5_000);
    assert.equal(DEFAULT_SETTINGS.liveCapitalLimit, 50_000);
    assert.equal(DEFAULT_SETTINGS.liveAutoTradingEnabled, false);
  });
});
