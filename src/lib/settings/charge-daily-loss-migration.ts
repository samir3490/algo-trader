import type { AppSettings } from "@/lib/firebase";

export const CHARGE_DAILY_LOSS_MIGRATION_FLAG = "chargeAndDailyLossDefaultsV1";
export const MIGRATED_MAX_DAILY_LOSS = 50_000;

export interface ChargeDailyLossMigration {
  settings: AppSettings;
  patch: Record<string, unknown> | null;
}

function storedNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * One-shot: stored charge simulation off, or daily loss limit 0, move to the
 * remediated defaults. After the flag is stored, a later user choice is kept.
 */
export function migrateChargeAndDailyLossDefaults(
  raw: Record<string, unknown>,
  settings: AppSettings
): ChargeDailyLossMigration {
  if (raw[CHARGE_DAILY_LOSS_MIGRATION_FLAG] === true) {
    return { settings, patch: null };
  }

  const next = { ...settings };
  const patch: Record<string, unknown> = {
    [CHARGE_DAILY_LOSS_MIGRATION_FLAG]: true,
  };

  if (raw.simulateBrokerage !== true) {
    next.simulateBrokerage = true;
    patch.simulateBrokerage = true;
  }

  const storedLoss = storedNumber(raw.maxDailyLoss);
  if (storedLoss == null || storedLoss === 0) {
    next.maxDailyLoss = MIGRATED_MAX_DAILY_LOSS;
    patch.maxDailyLoss = MIGRATED_MAX_DAILY_LOSS;
  }

  return { settings: next, patch };
}
