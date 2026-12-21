/** Research-only private-market / IPO opportunity (no apply/invest). */

export type PrivateMarketKind =
  | "ipo"
  | "unlisted"
  | "lvx"
  | "corporate_bond"
  | "govt_bond"
  | "ncd"
  | "reit"
  | "invit"
  | "rights"
  | "buyback";

export type StrengthLabel = "Strong" | "Watch" | "Weak";
export type RiskLevel = "Low" | "Medium" | "High" | "Critical";
export type DataConfidence = "High" | "Medium" | "Low";
export type Recommendation =
  | "Consider"
  | "Watch"
  | "Avoid"
  | "Insufficient data";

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
  /** Raw size as published (may be share count on NSE) */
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
  /** Operating / EBITDA margin % if published */
  operatingMarginPct?: number;
  /** Company OPM minus peer-average OPM (pp), when peer table exists */
  peerMarginGapPp?: number;
  /** Tracker “fire” / qualitative rating 1–5 */
  fireRating?: number;
  /** Bond / NCD */
  creditRating?: string;
  yieldPct?: number;
  couponPct?: number;
  faceValue?: number;
  /** REIT / InvIT */
  nav?: number;
  distributionYieldPct?: number;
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

/** Full research analysis computed on read — never invents missing inputs. */
export interface OpportunityAnalysis {
  strength: StrengthScore;
  /** IPO: short-term listing / GMP-demand oriented score 0–100 */
  listingGainScore?: number;
  /** IPO: fundamentals / quality oriented score 0–100 */
  longTermScore?: number;
  riskLevel: RiskLevel;
  dataConfidence: DataConfidence;
  recommendation: Recommendation;
  /** Serious concerns; when present may override label/score */
  redFlags: string[];
  /** Softer negatives that still affect score / display */
  cautionNotes: string[];
  investmentHorizon: string;
  /** Estimated min ticket when lot × price (or published) is known */
  minInvestmentEstimate?: number;
  capitalBlockingNote?: string;
}

export interface ScoredPrivateMarketItem
  extends PrivateMarketItem,
    OpportunityAnalysis {
  /** Present when the user recorded a dummy paper buy on this row. */
  paper?: {
    qty: number;
    buyPrice: number;
    invested: number;
    boughtAt: string;
    ltp: number | null;
    pnlPct: number | null;
    currentValue: number | null;
    markSource?: string;
  };
}

export interface PrivateMarketsSnapshot {
  fetchedAt: string;
  sources: string[];
  items: PrivateMarketItem[];
  errors?: string[];
}

export const PRIVATE_MARKET_KINDS: PrivateMarketKind[] = [
  "ipo",
  "unlisted",
  "lvx",
  "corporate_bond",
  "govt_bond",
  "ncd",
  "reit",
  "invit",
  "rights",
  "buyback",
];
