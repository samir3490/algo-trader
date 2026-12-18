import type { PrivateMarketItem } from "@/lib/private-markets/types";
import type { PrivateMarketPaperPosition } from "@/lib/private-markets/paper-types";
import { fetchUnlistedPageLtp } from "@/lib/private-markets/fetch-unlisted-ltp";

function unitPrice(item: PrivateMarketItem): number | null {
  if (item.priceHigh != null && item.priceHigh > 0) return item.priceHigh;
  if (item.priceLow != null && item.priceLow > 0) return item.priceLow;
  if (item.minInvestment != null && item.lotSize != null && item.lotSize > 0) {
    return item.minInvestment / item.lotSize;
  }
  const m = (item.priceText || "").replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  if (m) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

export interface PaperBuyPlan {
  qty: number;
  buyPrice: number;
  invested: number;
  notes: string;
}

/** Size a dummy paper buy: IPO = 1 lot at issue; unlisted = 1 share at LTP. */
export async function planPaperBuy(
  item: PrivateMarketItem
): Promise<PaperBuyPlan | { error: string }> {
  if (item.kind === "ipo") {
    const px = unitPrice(item);
    if (px == null) {
      return { error: "IPO issue price unavailable — cannot size paper buy" };
    }
    const qty =
      item.lotSize != null && item.lotSize > 0
        ? item.lotSize
        : item.minInvestment != null && item.minInvestment > 0
          ? Math.max(1, Math.round(item.minInvestment / px))
          : 1;
    const invested = Math.round(qty * px * 100) / 100;
    return {
      qty,
      buyPrice: px,
      invested,
      notes: `Paper IPO: ${qty} shares (1 lot) @ ₹${px}`,
    };
  }

  if (item.kind === "unlisted") {
    let px = unitPrice(item);
    let note = "snapshot LTP";
    if (item.sourceUrl) {
      const live = await fetchUnlistedPageLtp(item.sourceUrl);
      if (live) {
        px = live.ltp;
        note = "UnlistedZone LTP";
      }
    }
    if (px == null) {
      return { error: "Unlisted LTP unavailable — cannot paper buy" };
    }
    return {
      qty: 1,
      buyPrice: px,
      invested: Math.round(px * 100) / 100,
      notes: `Paper unlisted: 1 share @ ₹${px} (${note})`,
    };
  }

  // LVX: use published min ticket or price if present
  const px = unitPrice(item);
  if (item.minInvestment != null && item.minInvestment > 0) {
    return {
      qty: 1,
      buyPrice: item.minInvestment,
      invested: item.minInvestment,
      notes: `Paper LVX: min ticket ₹${item.minInvestment}`,
    };
  }
  if (px != null) {
    return {
      qty: 1,
      buyPrice: px,
      invested: px,
      notes: `Paper LVX: 1 unit @ ₹${px}`,
    };
  }
  return { error: "No price / min investment for this LVX deal" };
}

export function buildPaperPosition(
  item: PrivateMarketItem,
  plan: PaperBuyPlan
): PrivateMarketPaperPosition {
  const now = new Date().toISOString();
  return {
    id: `paper:${item.id}`,
    opportunityId: item.id,
    name: item.name,
    kind: item.kind,
    qty: plan.qty,
    buyPrice: plan.buyPrice,
    invested: plan.invested,
    boughtAt: now,
    sourceUrl: item.sourceUrl,
    sourceName: item.sourceName,
    notes: plan.notes,
  };
}

/** Grey-market style mark for IPO: issue + GMP when available. */
export function markPriceFromOpportunity(
  item: PrivateMarketItem | undefined,
  buyPrice: number
): { ltp: number | null; markSource?: string } {
  if (!item) return { ltp: null };
  if (item.kind === "ipo") {
    const issue = unitPrice(item);
    if (issue != null && item.gmp != null) {
      return { ltp: issue + item.gmp, markSource: "issue+GMP" };
    }
    if (issue != null) return { ltp: issue, markSource: "issue price" };
    return { ltp: buyPrice, markSource: "entry (no mark)" };
  }
  const px = unitPrice(item);
  if (px != null) return { ltp: px, markSource: "snapshot LTP" };
  return { ltp: null };
}
