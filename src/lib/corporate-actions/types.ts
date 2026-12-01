/** Share-multiplier corporate actions: splits and bonus issues. */
export type CorporateActionType = "split" | "bonus";

export type CorporateActionSource =
  | "calendar"
  | "broker"
  | "price_gap"
  | "manual";

/**
 * `ratio` = post / pre share count factor.
 * 2:1 split or 1:1 bonus → ratio 2 (qty × 2, prices ÷ 2).
 */
export interface CorporateActionEvent {
  symbol: string;
  exchange: string;
  type: CorporateActionType;
  ratio: number;
  /** IST calendar date YYYY-MM-DD when adjustment applies (ex / effective). */
  effectiveDateIST: string;
  source: CorporateActionSource;
  detectedAt: string;
  note?: string;
  /** Applied to paper books. */
  appliedPaper?: boolean;
  /** Applied to live algo peaks / basis cache. */
  appliedLive?: boolean;
}

export interface AdjustableBasis {
  symbol: string;
  exchange?: string;
  qty: number;
  avgPrice: number;
  /** Optional peak / trail high-water mark. */
  peakPrice?: number;
  entryPrice?: number;
  ltp?: number;
}

export interface AdjustmentResult<T> {
  adjusted: T;
  ratio: number;
  changed: boolean;
}

/** Day-move large enough to look like an unadjusted CA, not a normal stop. */
export const CA_GAP_GUARD_PERCENT = 40;

/** How close price/qty ratios must be to a clean integer factor. */
export const CA_RATIO_TOLERANCE = 0.12;
