/**
 * Curated governance / controversy flags matched by company name.
 * Only include issues with a clear public rationale — never invent.
 */
export interface GovernanceWatchEntry {
  /** Case-insensitive substring / pattern against company name */
  match: RegExp;
  flag: string;
  /** Short public rationale shown in UI */
  detail: string;
}

export const GOVERNANCE_WATCHLIST: GovernanceWatchEntry[] = [
  {
    match: /polymatech/i,
    flag: "Corporate governance concerns",
    detail:
      "Polymatech: reported corporate governance issues — treat as Avoid until independent clearance",
  },
  {
    match: /\bonix\b/i,
    flag: "Corporate governance concerns",
    detail:
      "Onix: reported corporate governance issues — treat as Avoid until independent clearance",
  },
];

export function governanceFlagsForName(name: string): string[] {
  const flags: string[] = [];
  for (const entry of GOVERNANCE_WATCHLIST) {
    if (entry.match.test(name || "")) {
      flags.push(entry.detail);
    }
  }
  return flags;
}

/** Keyword scan of notes / stage / segment for additional negatives already in data. */
export function textualNegativeFlags(item: {
  notes?: string;
  stage?: string;
  status?: string;
  segment?: string;
}): string[] {
  const blob = [item.notes, item.stage, item.status, item.segment]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (!blob) return [];
  const flags: string[] = [];
  const checks: [RegExp, string][] = [
    [
      /governance|sebi.?order|show.?cause|vanishing|fraud|forensic/i,
      "Governance / regulatory keyword in source notes",
    ],
    [/promoter.?pledge|high.?pledge/i, "Promoter pledge risk mentioned"],
    [/default|npa|insolvency|ibc/i, "Default / insolvency keyword in source notes"],
    [/litigation|court.?case|criminal/i, "Litigation keyword in source notes"],
    [/flat.?sales|stagnant.?revenue|low.?margin/i, "Weak sales/margin keyword in source notes"],
  ];
  for (const [re, msg] of checks) {
    if (re.test(blob)) flags.push(msg);
  }
  return flags;
}
