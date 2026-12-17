/** Research-only private-market / IPO opportunity (no apply/invest). */

export type PrivateMarketKind = "ipo" | "unlisted" | "lvx";

export type StrengthLabel = "Strong" | "Watch" | "Weak";

export interface PrivateMarketItem {
  id: string;
  name: string;
  kind: PrivateMarketKind;
  symbol?: string;
  sector?: string;
  /** Mainboard / SME / InvIT etc. */
  segment?: string;
  /** Issue or indicative price text / ₹ */
  priceText?: string;
  priceLow?: number;
  priceHigh?: number;
  /** Grey-market premium ₹ (unofficial) */
  gmp?: number;
  /** GMP as % of issue price */
  gmpPct?: number;
  openDate?: string;
  closeDate?: string;
  listingDate?: string;
  /** Subscription times (e.g. 2.2x) */
  subscriptionTimes?: number;
  /** Issue size in ₹ crore */
  issueSizeCr?: number;
  issueSize?: number;
  lotSize?: number;
  minInvestment?: number;
  /** Trailing / issue P/E if published */
  pe?: number;
  /** Price to book */
  pb?: number;
  /** Return on equity % */
  roe?: number;
  /** Return on capital employed % */
  roce?: number;
  /** Latest PAT ₹ Cr (or as published) */
  pat?: number;
  /** YoY revenue growth % if known */
  revenueGrowthPct?: number;
  /** Tracker “fire” / qualitative rating 1–5 */
  fireRating?: number;
  stage?: string;
  status?: string;
  sourceUrl: string;
  sourceName: string;
  fetchedAt: string;
  notes?: string;
  raw?: Record<string, unknown>;
}

export interface StrengthScore {
  score: number;
  label: StrengthLabel;
  reasons: string[];
}

export interface ScoredPrivateMarketItem extends PrivateMarketItem {
  strength: StrengthScore;
}

export interface PrivateMarketsSnapshot {
  fetchedAt: string;
  sources: string[];
  items: PrivateMarketItem[];
  errors?: string[];
}
