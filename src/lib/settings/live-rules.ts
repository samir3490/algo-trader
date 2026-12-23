import type { AppSettings } from "@/lib/firebase";
import { PAPER_RULE_CATALOG, type PaperRuleKey } from "./paper-rules";

/**
 * Live-trading rules — boolean gates only.
 * Order size, stop %, max positions, min signals are editable on the Live Trading tab.
 */
export type LiveRuleKey =
  | "liveAutoTradingEnabled"
  | "liveRuleStrategySellsOff"
  | "liveRuleClearRebuyLocks"
  | "liveRulePreferStrongSectors"
  | "liveRuleAutoSeedUniverse"
  | "liveRuleRegimeWeighting"
  | "liveRuleEntryConnectedExits"
  | "liveRuleNotifyEmailDigest"
  | "liveRuleNotifyRiskExits"
  | "liveRuleNotifyWeeklyShortlist"
  | "liveRuleEnforceCapitalLimits";

export interface LiveRuleDefinition {
  key: LiveRuleKey;
  category: string;
  label: string;
  description: string;
  defaultOn: boolean;
  /** Matching paper rule when this is a 1:1 copy. */
  paperKey?: PaperRuleKey;
  /**
   * When true, Settings shows the inverse of the stored flag (clear-locks OFF
   * displays as “No same-day rebuy” ON).
   */
  invertUi?: boolean;
}

/** Paper rule → live rule key (same defaultOn as paper catalog). */
export const PAPER_TO_LIVE_RULE: Record<PaperRuleKey, LiveRuleKey> = {
  ruleStrategySellsOff: "liveRuleStrategySellsOff",
  ruleClearRebuyLocks: "liveRuleClearRebuyLocks",
  rulePreferStrongSectors: "liveRulePreferStrongSectors",
  ruleAutoSeedUniverse: "liveRuleAutoSeedUniverse",
  enableRegimeWeighting: "liveRuleRegimeWeighting",
  enableEntryConnectedExits: "liveRuleEntryConnectedExits",
  notifyEmailDigest: "liveRuleNotifyEmailDigest",
  notifyRiskExits: "liveRuleNotifyRiskExits",
  notifyWeeklyShortlist: "liveRuleNotifyWeeklyShortlist",
};

function paperDefault(key: PaperRuleKey): boolean {
  return PAPER_RULE_CATALOG.find((r) => r.key === key)?.defaultOn ?? true;
}

export const LIVE_RULE_CATALOG: LiveRuleDefinition[] = [
  {
    key: "liveAutoTradingEnabled",
    category: "Master",
    label: "Automatic live trading",
    description:
      "Kill switch. When on (and ENABLE_LIVE_TRADING=true on the server), cron places real Zerodha orders. Off = paper-only. Test on paper first, then enable here.",
    defaultOn: false,
  },
  {
    key: "liveRuleEnforceCapitalLimits",
    category: "Sizing",
    label: "Enforce ₹ capital + per-trade limits",
    description:
      "Block live buys that exceed Total capital limit or Order size per trade (editable on the Live Trading tab).",
    defaultOn: true,
  },
  {
    key: "liveRuleStrategySellsOff",
    category: "Exits",
    label: "Ignore strategy SELL signals",
    description:
      "When on, live exits only via stop/trailing — not strategy SELL signals. Turn off to allow strategy sells. Only on/off for this (no duplicate on the Live Trading tab).",
    defaultOn: paperDefault("ruleStrategySellsOff"),
    paperKey: "ruleStrategySellsOff",
  },
  {
    key: "liveRuleClearRebuyLocks",
    category: "Gates",
    label: "No same-day rebuy after sell",
    description:
      "Live only (Paper has its own matching rule). On by default: after a sell, block the same share for the rebuy cooldown (1 week). Off: clear live rebuy & day locks each scan.",
    defaultOn: paperDefault("ruleClearRebuyLocks"),
    paperKey: "ruleClearRebuyLocks",
    invertUi: true,
  },
  {
    key: "liveRulePreferStrongSectors",
    category: "Ranking",
    label: "Strong sectors only for buys",
    description:
      "Live buys prefer leading Nifty sectors and skip lagging sectors. Names with no sector still pass. Same default as paper.",
    defaultOn: paperDefault("rulePreferStrongSectors"),
    paperKey: "rulePreferStrongSectors",
  },
  {
    key: "liveRuleAutoSeedUniverse",
    category: "Universe",
    label: "Auto-seed NSE EQ scanners",
    description:
      "Same idea as paper: keep live scanners on the NSE mainboard EQ list so live signals are not limited to Nifty 50 or Top 100.",
    defaultOn: paperDefault("ruleAutoSeedUniverse"),
    paperKey: "ruleAutoSeedUniverse",
  },
  {
    key: "liveRuleRegimeWeighting",
    category: "Ranking",
    label: "Regime-weighted buys (Nifty ADX)",
    description:
      "Boosts or dampens live buy confidence using Nifty ADX. Same default as paper.",
    defaultOn: paperDefault("enableRegimeWeighting"),
    paperKey: "enableRegimeWeighting",
  },
  {
    key: "liveRuleEntryConnectedExits",
    category: "Exits",
    label: "Entry-connected sell filters",
    description:
      "When live strategy sells are on, only count SELL signals compatible with entry. Same default as paper.",
    defaultOn: paperDefault("enableEntryConnectedExits"),
    paperKey: "enableEntryConnectedExits",
  },
  {
    key: "liveRuleNotifyEmailDigest",
    category: "Email",
    label: "One email per scan (digest)",
    description:
      "Include live fills in the scan digest email. Same default as paper.",
    defaultOn: paperDefault("notifyEmailDigest"),
    paperKey: "notifyEmailDigest",
  },
  {
    key: "liveRuleNotifyRiskExits",
    category: "Email",
    label: "Include stop/target exits in emails",
    description:
      "Email when live stop-loss or take-profit sells fire. Same default as paper.",
    defaultOn: paperDefault("notifyRiskExits"),
    paperKey: "notifyRiskExits",
  },
  {
    key: "liveRuleNotifyWeeklyShortlist",
    category: "Email",
    label: "Weekly shortlist email",
    description:
      "Include live context in the weekly shortlist digest when available. Same default as paper.",
    defaultOn: paperDefault("notifyWeeklyShortlist"),
    paperKey: "notifyWeeklyShortlist",
  },
];

export function isLiveRuleOn(
  settings: Partial<AppSettings> | null | undefined,
  key: LiveRuleKey
): boolean {
  const def = LIVE_RULE_CATALOG.find((r) => r.key === key);
  const raw = settings?.[key as keyof AppSettings];
  if (typeof raw === "boolean") return raw;
  return def?.defaultOn ?? false;
}

export function liveRulesSnapshot(
  settings: Partial<AppSettings>
): Record<LiveRuleKey, boolean> {
  const out = {} as Record<LiveRuleKey, boolean>;
  for (const rule of LIVE_RULE_CATALOG) {
    out[rule.key] = isLiveRuleOn(settings, rule.key);
  }
  return out;
}
