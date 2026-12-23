import { type AppSettings } from "@/lib/firebase";
import {
  DEFAULT_PAPER_MAX_ORDER_VALUE,
  DEFAULT_PAPER_MIN_ORDER_VALUE,
} from "@/lib/portfolio/paper-position-size";
import { isPaperRuleOn } from "./paper-rules";
import { isLiveRuleOn } from "./live-rules";

/** Defaults used when baking former “numeric rule” toggles into editable fields. */
export const SIMPLE_PAPER_MAX_POSITIONS = 10;
export const SIMPLE_PAPER_ORDER_NOTIONAL = 100_000;
/** Legacy default when the old “require 3+ signals” toggle was on. */
export const SIMPLE_PAPER_MIN_BUY_SIGNALS = 3;
/** Previous default: 4 hours. Stored values at this default move to one week. */
export const LEGACY_REBUY_COOLDOWN_MINUTES = 240;
/** Rebuy cooldown when clear-locks is off: one week before the same share can be bought again. */
export const SIMPLE_PAPER_REBUY_COOLDOWN_MINUTES = 7 * 24 * 60;

/**
 * Prefer stored sizing mode — numeric “Fixed ₹1L” rule toggles are retired;
 * edit paperOrderNotional / positionSizingMode on the Paper tab instead.
 */
export function effectivePositionSizingMode(
  settings?: {
    positionSizingMode?: AppSettings["positionSizingMode"];
    positionPct?: number;
    ruleFixedNotional1L?: boolean;
  }
): AppSettings["positionSizingMode"] {
  return settings?.positionSizingMode ?? "notional";
}

/** True when stored profile still has the old clear-locks + zero-cooldown combo. */
export function hasLegacyChurnDefaults(
  settings: Pick<
    AppSettings,
    "ruleClearRebuyLocks" | "rebuyCooldownMinutes" | "noSameDayRebuyAfterSell"
  >
): boolean {
  return (
    settings.ruleClearRebuyLocks === true &&
    (settings.rebuyCooldownMinutes ?? 0) <= 0 &&
    settings.noSameDayRebuyAfterSell !== true
  );
}

/**
 * Align settings: bake former numeric rule toggles into editable fields once,
 * then stop overriding user numbers on every load.
 */
export function normalizeAppSettings(settings: AppSettings): AppSettings {
  const paperMaxOrderValue = Math.max(
    1000,
    settings.paperMaxOrderValue || DEFAULT_PAPER_MAX_ORDER_VALUE
  );

  let paperMinOrderValue = settings.paperMinOrderValue ?? DEFAULT_PAPER_MIN_ORDER_VALUE;
  paperMinOrderValue = Math.min(
    paperMaxOrderValue,
    Math.max(0, paperMinOrderValue)
  );

  const next: AppSettings = {
    ...settings,
    paperMaxOrderValue,
    paperMinOrderValue,
  };

  // --- One-shot: bake numeric rule toggles into editable fields, then retire toggles ---
  if (settings.ruleFixedNotional1L === true) {
    // Rule historically forced ₹1L notional on every scan.
    next.positionSizingMode = "notional";
    next.paperOrderNotional = SIMPLE_PAPER_ORDER_NOTIONAL;
    next.ruleFixedNotional1L = false;
  }

  if (settings.ruleBasicExits2and5 === true) {
    next.autoStopLoss = true;
    next.autoTakeProfit = true;
    next.stopLossPercent = 4;
    next.takeProfitPercent = 5;
    next.autoTrailingStop = true;
    next.trailingStopPercent = 2;
    next.trailingStopAfterTargetPercent = 2;
    next.maxHoldDays = 0;
    next.noProgressDays = 0;
    next.autoPauseEnabled = false;
    next.ruleBasicExits2and5 = false;
  }

  if (settings.ruleMaxPositions25 === true) {
    next.maxPositions = SIMPLE_PAPER_MAX_POSITIONS;
    next.ruleMaxPositions25 = false;
  }

  if (settings.ruleMinBuySignals2 === true) {
    next.minBuySignals = SIMPLE_PAPER_MIN_BUY_SIGNALS;
    next.ruleMinBuySignals2 = false;
  } else if (!(Number(next.minBuySignals) > 0)) {
    next.minBuySignals = Math.max(1, Number(settings.minBuySignals) || 1);
  }

  if (settings.liveRuleFixedOrderNotional === true) {
    next.liveOrderNotional =
      Number(settings.liveOrderNotional) > 0
        ? Number(settings.liveOrderNotional)
        : 5_000;
    next.liveRuleFixedOrderNotional = false;
  }

  if (settings.liveRuleBasicExits2and5 === true) {
    next.liveAutoStopLoss = true;
    next.liveAutoTakeProfit = true;
    next.liveStopLossPercent = 4;
    next.liveTakeProfitPercent = 5;
    next.liveAutoTrailingStop = true;
    next.liveTrailingStopPercent = 2;
    next.liveTrailingStopAfterTargetPercent = 2;
    next.liveRuleBasicExits2and5 = false;
  }

  if (settings.liveRuleMaxPositions10 === true) {
    next.liveMaxPositions = SIMPLE_PAPER_MAX_POSITIONS;
    next.liveRuleMaxPositions10 = false;
  }

  if (settings.liveRuleMinBuySignals3 === true) {
    next.liveMinBuySignals = SIMPLE_PAPER_MIN_BUY_SIGNALS;
    next.liveRuleMinBuySignals3 = false;
  } else if (!(Number(next.liveMinBuySignals) > 0)) {
    next.liveMinBuySignals = Math.max(
      1,
      Number(settings.liveMinBuySignals) || 1
    );
  }

  // Ensure retired toggles stay off even if Firestore still has true from older clients.
  next.ruleFixedNotional1L = false;
  next.ruleBasicExits2and5 = false;
  next.ruleMaxPositions25 = false;
  next.ruleMinBuySignals2 = false;
  next.liveRuleFixedOrderNotional = false;
  next.liveRuleBasicExits2and5 = false;
  next.liveRuleMaxPositions10 = false;
  next.liveRuleMinBuySignals3 = false;

  if (isPaperRuleOn(settings, "ruleStrategySellsOff")) {
    next.enableStrategySellSignals = false;
    next.minHoldMinutesBeforeSell = 0;
  }

  // Old default was clear-locks ON + zero cooldown (stop-out → same-day rebuy).
  const legacyChurnDefaults = hasLegacyChurnDefaults(settings);
  if (legacyChurnDefaults) {
    next.ruleClearRebuyLocks = false;
  }

  // Paper / live clear-locks are independent. Minute fields stay in settings;
  // resolveRebuyGate() applies them per mode at scan time.
  const storedCooldown = Number(next.rebuyCooldownMinutes);
  if (
    !Number.isFinite(storedCooldown) ||
    storedCooldown <= 0 ||
    storedCooldown === LEGACY_REBUY_COOLDOWN_MINUTES ||
    storedCooldown < SIMPLE_PAPER_REBUY_COOLDOWN_MINUTES
  ) {
    next.rebuyCooldownMinutes = SIMPLE_PAPER_REBUY_COOLDOWN_MINUTES;
  }
  // Paper-facing derived flag (live uses liveRuleClearRebuyLocks via resolveRebuyGate).
  next.noSameDayRebuyAfterSell = !isPaperRuleOn(next, "ruleClearRebuyLocks");
  if (legacyChurnDefaults && (settings.maxRoundTripsPerSymbolPerDay ?? 0) <= 0) {
    next.maxRoundTripsPerSymbolPerDay = 1;
  }

  // Keep notification / regime booleans as stored (Rules tab writes them).
  next.enableRegimeWeighting = isPaperRuleOn(settings, "enableRegimeWeighting");
  next.enableEntryConnectedExits = isPaperRuleOn(
    settings,
    "enableEntryConnectedExits"
  );
  next.notifyEmailDigest = isPaperRuleOn(settings, "notifyEmailDigest");
  next.notifyRiskExits = isPaperRuleOn(settings, "notifyRiskExits");
  next.notifyWeeklyShortlist = isPaperRuleOn(settings, "notifyWeeklyShortlist");

  // Live rules (independent of paper).
  next.liveAutoTradingEnabled = isLiveRuleOn(next, "liveAutoTradingEnabled");
  next.liveRuleEnforceCapitalLimits = isLiveRuleOn(
    next,
    "liveRuleEnforceCapitalLimits"
  );

  // Trailing stop always on for paper + live (user-requested default).
  next.autoTrailingStop = true;
  if (!(next.trailingStopPercent > 0)) next.trailingStopPercent = 2;
  if (!(next.trailingStopAfterTargetPercent > 0)) {
    next.trailingStopAfterTargetPercent = next.trailingStopPercent;
  }
  next.liveAutoTrailingStop = true;
  if (!(Number(next.liveTrailingStopPercent) > 0)) {
    next.liveTrailingStopPercent = 2;
  }
  if (!(Number(next.liveTrailingStopAfterTargetPercent) > 0)) {
    next.liveTrailingStopAfterTargetPercent =
      next.liveTrailingStopPercent ?? next.trailingStopAfterTargetPercent;
  }
  if (isLiveRuleOn(next, "liveRuleStrategySellsOff")) {
    next.liveEnableStrategySellSignals = false;
  }
  next.liveEnableRegimeWeighting = isLiveRuleOn(next, "liveRuleRegimeWeighting");
  next.liveEnableEntryConnectedExits = isLiveRuleOn(
    next,
    "liveRuleEntryConnectedExits"
  );
  // Live never mirrors paper by default — keep books independent.
  if (next.liveMirrorPaperAutomation == null) {
    next.liveMirrorPaperAutomation = false;
  }

  if (!(Number(next.minBuySignals) > 0)) next.minBuySignals = 1;
  if (!(Number(next.liveMinBuySignals) > 0)) next.liveMinBuySignals = 1;
  if (!(Number(next.maxPositions) > 0)) next.maxPositions = SIMPLE_PAPER_MAX_POSITIONS;
  if (!(Number(next.liveMaxPositions) > 0)) {
    next.liveMaxPositions = SIMPLE_PAPER_MAX_POSITIONS;
  }
  if (!(Number(next.stopLossPercent) > 0)) next.stopLossPercent = 4;
  if (!(Number(next.liveStopLossPercent) > 0)) next.liveStopLossPercent = 4;

  return next;
}

/**
 * Fields to merge back to Firestore after anti-churn / numeric-rule bake.
 * Returns null when nothing needs persisting.
 */
export function antiChurnSettingsPersistPatch(
  before: AppSettings,
  after: AppSettings
): Partial<AppSettings> | null {
  const patch: Partial<AppSettings> = {};
  if (before.ruleClearRebuyLocks === true && after.ruleClearRebuyLocks === false) {
    patch.ruleClearRebuyLocks = false;
    patch.rebuyCooldownMinutes = after.rebuyCooldownMinutes;
    patch.noSameDayRebuyAfterSell = after.noSameDayRebuyAfterSell;
    patch.maxRoundTripsPerSymbolPerDay = after.maxRoundTripsPerSymbolPerDay;
  }
  if (before.rebuyCooldownMinutes !== after.rebuyCooldownMinutes) {
    patch.rebuyCooldownMinutes = after.rebuyCooldownMinutes;
  }

  const bakeKeys: (keyof AppSettings)[] = [
    "ruleFixedNotional1L",
    "ruleBasicExits2and5",
    "ruleMaxPositions25",
    "ruleMinBuySignals2",
    "liveRuleFixedOrderNotional",
    "liveRuleBasicExits2and5",
    "liveRuleMaxPositions10",
    "liveRuleMinBuySignals3",
    "paperOrderNotional",
    "stopLossPercent",
    "takeProfitPercent",
    "trailingStopPercent",
    "trailingStopAfterTargetPercent",
    "maxPositions",
    "minBuySignals",
    "liveOrderNotional",
    "liveStopLossPercent",
    "liveTakeProfitPercent",
    "liveTrailingStopPercent",
    "liveTrailingStopAfterTargetPercent",
    "liveMaxPositions",
    "liveMinBuySignals",
  ];
  for (const key of bakeKeys) {
    if (before[key] !== after[key]) {
      (patch as Record<string, unknown>)[key] = after[key];
    }
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

/** Resolve ₹ budget for a paper BUY from editable settings (no rule override). */
export function resolvePaperBuyNotional(settings: AppSettings): number {
  return Math.max(
    1000,
    settings.paperOrderNotional || SIMPLE_PAPER_ORDER_NOTIONAL
  );
}

/** Min distinct strategy BUY signals required (editable; default 1). */
export function resolveMinBuySignals(
  settings: Pick<AppSettings, "minBuySignals">
): number {
  return Math.max(1, Math.floor(Number(settings.minBuySignals) || 1));
}

export function resolveLiveMinBuySignals(
  settings: Pick<AppSettings, "liveMinBuySignals" | "minBuySignals">
): number {
  const n = Number(settings.liveMinBuySignals);
  if (n > 0) return Math.max(1, Math.floor(n));
  return resolveMinBuySignals(settings);
}
