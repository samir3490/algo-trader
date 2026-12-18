import type { PrivateMarketKind } from "@/lib/private-markets/types";

/** Dummy / paper research lot — not a real broker order. */
export interface PrivateMarketPaperPosition {
  id: string;
  opportunityId: string;
  name: string;
  kind: PrivateMarketKind;
  qty: number;
  /** Per-unit entry price (₹) */
  buyPrice: number;
  /** qty × buyPrice */
  invested: number;
  boughtAt: string;
  sourceUrl?: string;
  sourceName?: string;
  notes?: string;
}

export interface PrivateMarketPaperBook {
  positions: PrivateMarketPaperPosition[];
  updatedAt: string;
}

export interface MarkedPaperPosition extends PrivateMarketPaperPosition {
  ltp: number | null;
  ltpAt: string | null;
  /** (ltp - buyPrice) / buyPrice × 100 when LTP known */
  pnlPct: number | null;
  /** Current market value qty × ltp */
  currentValue: number | null;
  markSource?: string;
}
