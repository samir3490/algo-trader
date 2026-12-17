/** Research-only private-market / IPO opportunity (no apply/invest). */

export type PrivateMarketKind = "ipo" | "unlisted" | "lvx" | "news";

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
  /** Grey-market premium if known */
  gmp?: number;
  openDate?: string;
  closeDate?: string;
  listingDate?: string;
  /** Subscription times (e.g. 2.2x) */
  subscriptionTimes?: number;
  issueSize?: number;
  lotSize?: number;
  minInvestment?: number;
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
