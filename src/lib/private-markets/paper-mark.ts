import type { PrivateMarketItem } from "@/lib/private-markets/types";
import type {
  MarkedPaperPosition,
  PrivateMarketPaperPosition,
} from "@/lib/private-markets/paper-types";
import { markPriceFromOpportunity } from "@/lib/private-markets/paper-buy";
import { fetchUnlistedPageLtp } from "@/lib/private-markets/fetch-unlisted-ltp";

function pnlPct(buyPrice: number, ltp: number | null): number | null {
  if (ltp == null || buyPrice <= 0) return null;
  return Math.round(((ltp - buyPrice) / buyPrice) * 1000) / 10;
}

/** Mark paper lots using snapshot + live UnlistedZone LTP when possible. */
export async function markPaperPositions(
  positions: PrivateMarketPaperPosition[],
  opportunities: PrivateMarketItem[],
  opts?: { refreshUnlistedLtp?: boolean }
): Promise<MarkedPaperPosition[]> {
  const byId = new Map(opportunities.map((o) => [o.id, o]));
  const refresh = opts?.refreshUnlistedLtp !== false;

  const out: MarkedPaperPosition[] = [];
  for (const pos of positions) {
    const item = byId.get(pos.opportunityId);
    let ltp: number | null = null;
    let ltpAt: string | null = null;
    let markSource: string | undefined;

    if (pos.kind === "unlisted" && refresh && pos.sourceUrl) {
      const live = await fetchUnlistedPageLtp(pos.sourceUrl);
      if (live) {
        ltp = live.ltp;
        ltpAt = live.fetchedAt;
        markSource = "UnlistedZone LTP";
      }
    }

    if (ltp == null) {
      const m = markPriceFromOpportunity(item, pos.buyPrice);
      ltp = m.ltp;
      markSource = m.markSource;
      ltpAt = item?.fetchedAt || null;
    }

    out.push({
      ...pos,
      ltp,
      ltpAt,
      pnlPct: pnlPct(pos.buyPrice, ltp),
      currentValue:
        ltp != null ? Math.round(pos.qty * ltp * 100) / 100 : null,
      markSource,
    });
  }
  return out;
}
