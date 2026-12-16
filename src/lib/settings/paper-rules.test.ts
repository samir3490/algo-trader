import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isPaperRuleOn,
  paperRulesSnapshot,
  PAPER_RULE_CATALOG,
} from "./paper-rules";

describe("paper rules catalog", () => {
  it("has no retired numeric toggles", () => {
    const keys = PAPER_RULE_CATALOG.map((r) => r.key);
    assert.equal(keys.includes("ruleStrategySellsOff" as never), true);
    assert.equal(
      keys.some((k) =>
        [
          "ruleFixedNotional1L",
          "ruleBasicExits2and5",
          "ruleMaxPositions25",
          "ruleMinBuySignals2",
        ].includes(k as string)
      ),
      false
    );
  });

  it("defaults clear-locks off and min-signal quality rules removed", () => {
    assert.equal(isPaperRuleOn({}, "ruleClearRebuyLocks"), false);
    assert.equal(isPaperRuleOn({}, "ruleStrategySellsOff"), true);
  });

  it("snapshots only boolean gates", () => {
    const snap = paperRulesSnapshot({});
    assert.equal(snap.ruleClearRebuyLocks, false);
    assert.equal(snap.rulePreferStrongSectors, true);
  });
});
