import type { AppSettings } from "@/lib/firebase";
import { isPaperRuleOn } from "@/lib/settings/paper-rules";
import { isLiveRuleOn } from "@/lib/settings/live-rules";
import { SIMPLE_PAPER_REBUY_COOLDOWN_MINUTES } from "@/lib/settings/normalize-settings";

export type RebuyGateMode = "paper" | "live";

export interface ResolvedRebuyGate {
  /** Stored clear-locks flag is ON → allow immediate rebuy. */
  clearLocks: boolean;
  noSameDayRebuyAfterSell: boolean;
  rebuyCooldownMinutes: number;
  maxRoundTripsPerSymbolPerDay: number;
}

/**
 * Per-mode rebuy / day-lock gate. Paper and live each have their own
 * “No same-day rebuy” Rules toggle (default ON via inverted clear-locks).
 */
export function resolveRebuyGate(
  settings: Partial<AppSettings> | null | undefined,
  mode: RebuyGateMode
): ResolvedRebuyGate {
  const clearLocks =
    mode === "live"
      ? isLiveRuleOn(settings, "liveRuleClearRebuyLocks")
      : isPaperRuleOn(settings, "ruleClearRebuyLocks");

  if (clearLocks) {
    return {
      clearLocks: true,
      noSameDayRebuyAfterSell: false,
      rebuyCooldownMinutes: 0,
      maxRoundTripsPerSymbolPerDay: 0,
    };
  }

  const minutes = Number(settings?.rebuyCooldownMinutes);
  const trips = Number(settings?.maxRoundTripsPerSymbolPerDay);
  return {
    clearLocks: false,
    noSameDayRebuyAfterSell: true,
    rebuyCooldownMinutes:
      minutes > 0 ? minutes : SIMPLE_PAPER_REBUY_COOLDOWN_MINUTES,
    maxRoundTripsPerSymbolPerDay: trips > 0 ? trips : 1,
  };
}
