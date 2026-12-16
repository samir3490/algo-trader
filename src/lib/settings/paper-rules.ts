import type { AppSettings } from "@/lib/firebase";

/**
 * Catalog of paper-trading rules shown in Settings → Paper Rules.
 * Numeric knobs (order size, stop %, max positions, min signals) live on the
 * Paper Trading tab as editable fields — not toggles.
 */
export type PaperRuleKey =
  | "ruleStrategySellsOff"
  | "ruleClearRebuyLocks"
  | "rulePreferStrongSectors"
  | "ruleAutoSeedUniverse"
  | "enableRegimeWeighting"
  | "enableEntryConnectedExits"
  | "notifyWeeklyShortlist"
  | "notifyEmailDigest"
  | "notifyRiskExits";

export interface PaperRuleDefinition {
  key: PaperRuleKey;
  category: string;
  label: string;
  description: string;
  /** Default when unset in Firestore. */
  defaultOn: boolean;
  /**
   * When true, Settings shows the inverse of the stored flag (e.g. stored
   * clear-locks OFF displays as “No same-day rebuy” ON).
   */
  invertUi?: boolean;
}

export const PAPER_RULE_CATALOG: PaperRuleDefinition[] = [
  {
    key: "ruleStrategySellsOff",
    category: "Exits",
    label: "Ignore strategy SELL signals",
    description:
      "When on, exits only via stop/trailing (and MIS square-off) — not strategy SELL signals. Turn off to allow strategy sells. This is the only on/off for strategy sells (no duplicate on the Paper Trading tab).",
    defaultOn: true,
  },
  {
    key: "ruleClearRebuyLocks",
    category: "Gates",
    label: "No same-day rebuy after sell",
    description:
      "One shared gate for paper + live (not repeated on Live Rules or Trading tabs). On (recommended): after a sell, block same-symbol rebuy until tomorrow and keep cooldown / round-trip caps — edit minutes on Paper Trading. Off: clear rebuy & day locks each scan so immediate rebuy is allowed.",
    // Stored as ruleClearRebuyLocks (default off = enforce ban). UI inverts.
    defaultOn: false,
    invertUi: true,
  },
  {
    key: "rulePreferStrongSectors",
    category: "Ranking",
    label: "Strong sectors only for buys",
    description:
      "Buys only names in today's leading Nifty sectors. Skips lagging and unknown sectors, and skips all buys if sector data fails to load. Turn off to allow any sector, ranked by signal count / confidence.",
    defaultOn: true,
  },
  {
    key: "ruleAutoSeedUniverse",
    category: "Universe",
    label: "Auto-seed Nifty 50 scanners",
    description:
      "If too few universe strategies are running, replace paper strategies with the full Nifty 50 scanner set so BUY signals appear. Turn off to keep only the strategies you started.",
    defaultOn: true,
  },
  {
    key: "enableRegimeWeighting",
    category: "Ranking",
    label: "Regime-weighted buys (Nifty ADX)",
    description:
      "Boosts or dampens strategy confidence using Nifty ADX trend vs mean-reversion regime.",
    defaultOn: true,
  },
  {
    key: "enableEntryConnectedExits",
    category: "Exits",
    label: "Entry-connected sell filters",
    description:
      "When strategy sells are on, only count SELL signals compatible with how the position was entered.",
    defaultOn: true,
  },
  {
    key: "notifyEmailDigest",
    category: "Email",
    label: "One email per scan (digest)",
    description:
      "Single summary email per strategy run instead of one email per stock.",
    defaultOn: true,
  },
  {
    key: "notifyRiskExits",
    category: "Email",
    label: "Include stop/target exits in emails",
    description: "Email when auto stop-loss or take-profit sells fire.",
    defaultOn: true,
  },
  {
    key: "notifyWeeklyShortlist",
    category: "Email",
    label: "Weekly shortlist email",
    description:
      "Sunday digest of shortlisted shares — why bought and why not, with sector context.",
    defaultOn: true,
  },
];

export function isPaperRuleOn(
  settings: Partial<AppSettings> | null | undefined,
  key: PaperRuleKey
): boolean {
  const def = PAPER_RULE_CATALOG.find((r) => r.key === key);
  const raw = settings?.[key as keyof AppSettings];
  if (typeof raw === "boolean") return raw;
  return def?.defaultOn ?? true;
}

export function paperRulesSnapshot(
  settings: Partial<AppSettings>
): Record<PaperRuleKey, boolean> {
  const out = {} as Record<PaperRuleKey, boolean>;
  for (const rule of PAPER_RULE_CATALOG) {
    out[rule.key] = isPaperRuleOn(settings, rule.key);
  }
  return out;
}
