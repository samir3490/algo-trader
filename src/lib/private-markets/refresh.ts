import type { Firestore } from "firebase-admin/firestore";
import { fetchNseIpoItems } from "@/lib/private-markets/fetch-nse-ipos";
import { fetchUnlistedZoneItems } from "@/lib/private-markets/fetch-unlistedzone";
import {
  fetchInvestorGainIpoItems,
  normalizeCompanyKey,
} from "@/lib/private-markets/fetch-investorgain";
import { enrichItemsWithGovernanceSignals } from "@/lib/private-markets/fetch-governance-signals";
import {
  loadPrivateMarketsSnapshot,
  savePrivateMarketsSnapshot,
} from "@/lib/private-markets/store";
import type {
  PrivateMarketItem,
  PrivateMarketsSnapshot,
} from "@/lib/private-markets/types";
import { toIssueSizeCr } from "@/lib/private-markets/issue-size";

function mergeIpoRows(
  primary: PrivateMarketItem[],
  nse: PrivateMarketItem[]
): PrivateMarketItem[] {
  const byKey = new Map<string, PrivateMarketItem>();
  for (const row of primary) {
    byKey.set(normalizeCompanyKey(row.name), row);
  }
  for (const row of nse) {
    const key = normalizeCompanyKey(row.name);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, row);
      continue;
    }
    const merged: PrivateMarketItem = {
      ...existing,
      symbol: existing.symbol || row.symbol,
      subscriptionTimes:
        existing.subscriptionTimes ?? row.subscriptionTimes,
      openDate: existing.openDate || row.openDate,
      closeDate: existing.closeDate || row.closeDate,
      status:
        existing.status === "Open" || row.status === "Active"
          ? existing.status === "Open"
            ? "Open"
            : row.status || existing.status
          : existing.status || row.status,
      priceLow: existing.priceLow ?? row.priceLow,
      priceHigh: existing.priceHigh ?? row.priceHigh,
      priceText: existing.priceText || row.priceText,
      issueSize: existing.issueSize ?? row.issueSize,
      lotSize: existing.lotSize ?? row.lotSize,
      segment: existing.segment || row.segment,
      kind: existing.kind !== "ipo" ? existing.kind : row.kind,
      raw: { ig: existing.raw, nse: row.raw },
    };
    const issueSizeCr =
      existing.issueSizeCr ??
      row.issueSizeCr ??
      toIssueSizeCr({
        issueSize: merged.issueSize,
        priceHigh: merged.priceHigh,
        priceLow: merged.priceLow,
      });
    if (issueSizeCr != null) merged.issueSizeCr = issueSizeCr;
    byKey.set(key, merged);
  }
  return [...byKey.values()].map((row) => {
    if (row.issueSizeCr != null) return row;
    const cr = toIssueSizeCr({
      issueSize: row.issueSize,
      priceHigh: row.priceHigh,
      priceLow: row.priceLow,
    });
    return cr != null ? { ...row, issueSizeCr: cr } : row;
  });
}

/**
 * Daily refresh: InvestorGain (GMP/P/E) + NSE subscription + UnlistedZone
 * fundamentals + SEBI RSS / adverse NSE announcement governance hits.
 * Preserves LVX rows. No general news feed.
 */
export async function refreshPublicPrivateMarkets(
  db: Firestore
): Promise<PrivateMarketsSnapshot> {
  const errors: string[] = [];
  const sources: string[] = [];
  let ig: PrivateMarketItem[] = [];
  let nse: PrivateMarketItem[] = [];
  let unlisted: PrivateMarketItem[] = [];

  try {
    ig = await fetchInvestorGainIpoItems();
    sources.push("InvestorGain");
  } catch (e) {
    errors.push(
      `InvestorGain: ${e instanceof Error ? e.message : "fetch failed"}`
    );
  }

  try {
    nse = await fetchNseIpoItems();
    sources.push("NSE");
  } catch (e) {
    errors.push(`NSE: ${e instanceof Error ? e.message : "fetch failed"}`);
  }

  try {
    unlisted = await fetchUnlistedZoneItems();
    sources.push("UnlistedZone");
  } catch (e) {
    errors.push(
      `UnlistedZone: ${e instanceof Error ? e.message : "fetch failed"}`
    );
  }

  const existing = await loadPrivateMarketsSnapshot(db);
  const lvxKeep = (existing?.items || []).filter((i) => i.kind === "lvx");
  if (lvxKeep.length) sources.push("LVX");

  const ipos = mergeIpoRows(ig, nse);
  let fresh = [...ipos, ...unlisted];

  if (fresh.length === 0 && existing?.items?.length) {
    const withoutNews = existing.items.filter((i) => (i as { kind: string }).kind !== "news");
    return {
      ...existing,
      items: withoutNews,
      errors: [
        ...(errors.length ? errors : []),
        "Refresh failed — kept previous snapshot",
      ],
    };
  }

  // Auto governance: SEBI enforcement RSS + adverse NSE filings → notes
  try {
    const gov = await enrichItemsWithGovernanceSignals(fresh);
    fresh = gov.items;
    sources.push(...gov.sources);
    errors.push(...gov.errors);
  } catch (e) {
    errors.push(
      `Governance signals: ${e instanceof Error ? e.message : "enrich failed"}`
    );
  }

  const snapshot: PrivateMarketsSnapshot = {
    fetchedAt: new Date().toISOString(),
    sources: Array.from(new Set(sources)),
    items: [...fresh, ...lvxKeep],
    ...(errors.length ? { errors } : {}),
  };
  await savePrivateMarketsSnapshot(db, snapshot);
  return snapshot;
}
