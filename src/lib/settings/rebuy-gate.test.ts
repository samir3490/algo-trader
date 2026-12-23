import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_SETTINGS } from "@/lib/firebase";
import { resolveRebuyGate } from "./rebuy-gate";

describe("resolveRebuyGate", () => {
  it("defaults both modes to same-day ban ON (clear-locks off)", () => {
    const paper = resolveRebuyGate(DEFAULT_SETTINGS, "paper");
    const live = resolveRebuyGate(DEFAULT_SETTINGS, "live");
    assert.equal(paper.clearLocks, false);
    assert.equal(paper.noSameDayRebuyAfterSell, true);
    assert.equal(paper.rebuyCooldownMinutes, 10080);
    assert.equal(live.rebuyCooldownMinutes, 10080);
    assert.equal(live.clearLocks, false);
    assert.equal(live.noSameDayRebuyAfterSell, true);
  });

  it("allows independent paper vs live clear-locks", () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      ruleClearRebuyLocks: true,
      liveRuleClearRebuyLocks: false,
      rebuyCooldownMinutes: 120,
    };
    const paper = resolveRebuyGate(settings, "paper");
    const live = resolveRebuyGate(settings, "live");
    assert.equal(paper.clearLocks, true);
    assert.equal(paper.rebuyCooldownMinutes, 0);
    assert.equal(live.clearLocks, false);
    assert.equal(live.rebuyCooldownMinutes, 120);
    assert.equal(live.noSameDayRebuyAfterSell, true);
  });
});
