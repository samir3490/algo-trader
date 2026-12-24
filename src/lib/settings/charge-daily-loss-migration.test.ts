import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS } from "@/lib/firebase";
import { migrateChargeAndDailyLossDefaults } from "./charge-daily-loss-migration";

describe("migrateChargeAndDailyLossDefaults", () => {
  it("turns stored charges off and a zero daily loss into the defaults once", () => {
    const raw = {
      simulateBrokerage: false,
      maxDailyLoss: 0,
    };
    const first = migrateChargeAndDailyLossDefaults(raw, {
      ...DEFAULT_SETTINGS,
      simulateBrokerage: false,
      maxDailyLoss: 0,
    });
    assert.equal(first.settings.simulateBrokerage, true);
    assert.equal(first.settings.maxDailyLoss, 50_000);
    assert.equal(first.patch?.chargeAndDailyLossDefaultsV1, true);

    const later = migrateChargeAndDailyLossDefaults(
      {
        simulateBrokerage: false,
        maxDailyLoss: 0,
        chargeAndDailyLossDefaultsV1: true,
      },
      {
        ...DEFAULT_SETTINGS,
        simulateBrokerage: false,
        maxDailyLoss: 0,
      }
    );
    assert.equal(later.patch, null);
    assert.equal(later.settings.simulateBrokerage, false);
    assert.equal(later.settings.maxDailyLoss, 0);
  });

  it("keeps a stored positive daily loss", () => {
    const result = migrateChargeAndDailyLossDefaults(
      { simulateBrokerage: true, maxDailyLoss: 12_000 },
      { ...DEFAULT_SETTINGS, simulateBrokerage: true, maxDailyLoss: 12_000 }
    );
    assert.equal(result.settings.maxDailyLoss, 12_000);
    assert.equal(result.patch?.maxDailyLoss, undefined);
    assert.equal(result.patch?.chargeAndDailyLossDefaultsV1, true);
  });
});
