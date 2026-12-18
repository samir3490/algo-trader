import type { PrivateMarketItem } from "@/lib/private-markets/types";
import { toIssueSizeCr } from "@/lib/private-markets/issue-size";

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function parsePriceBand(text: string): { low?: number; high?: number; text: string } {
  const cleaned = text.replace(/Rs\.?/gi, "").trim();
  const m = cleaned.match(/([\d.]+)\s*to\s*([\d.]+)/i);
  if (m) {
    return { low: num(m[1]), high: num(m[2]), text: cleaned };
  }
  const single = num(cleaned.replace(/[^\d.]/g, ""));
  return single > 0
    ? { low: single, high: single, text: cleaned }
    : { text: cleaned || text };
}

/**
 * Current / upcoming IPOs from NSE public JSON (no API key).
 * @see https://www.nseindia.com/api/ipo-current-issue
 */
export async function fetchNseIpoItems(): Promise<PrivateMarketItem[]> {
  const now = new Date().toISOString();
  const res = await fetch("https://www.nseindia.com/api/ipo-current-issue", {
    headers: {
      Accept: "application/json",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      Referer: "https://www.nseindia.com/market-data/all-upcoming-issues-ipo",
    },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`NSE IPO HTTP ${res.status}`);
  }
  const raw = (await res.json()) as unknown;
  const list = Array.isArray(raw) ? raw : [];
  const out: PrivateMarketItem[] = [];

  for (const row of list) {
    const r = row as Record<string, unknown>;
    const name = String(r.companyName || "").trim();
    const symbol = String(r.symbol || "").trim().toUpperCase();
    if (!name) continue;
    const band = parsePriceBand(String(r.issuePrice || ""));
    const sub =
      num(r.noOfTotalMeantcons) ||
      num(r.noOfTime) ||
      0;
    const issueSize = num(r.issueSize);
    const segment = String(r.segment || r.series || "Equity");
    const issueSizeCr = toIssueSizeCr({
      issueSize: issueSize > 0 ? issueSize : undefined,
      priceHigh: band.high,
      priceLow: band.low,
    });
    const issueType = String(r.issueType || "").toLowerCase();
    let kind: PrivateMarketItem["kind"] = "ipo";
    if (issueType.includes("invit")) kind = "invit";
    else if (issueType.includes("reit")) kind = "reit";

    out.push({
      id: `${kind}:nse:${symbol || name.toLowerCase().replace(/\s+/g, "-")}`,
      name,
      kind,
      symbol: symbol || undefined,
      segment,
      priceText: band.text,
      priceLow: band.low,
      priceHigh: band.high,
      openDate: String(r.issueStartDate || r.orderStartDate || ""),
      closeDate: String(r.issueEndDate || r.orderEndDate || ""),
      ...(sub > 0 ? { subscriptionTimes: sub } : {}),
      ...(issueSize > 0 ? { issueSize } : {}),
      ...(issueSizeCr != null ? { issueSizeCr } : {}),
      status: String(r.status || "Active"),
      stage: String(r.issueType || ""),
      sourceUrl: `https://www.nseindia.com/market-data/all-upcoming-issues-ipo`,
      sourceName: "NSE",
      fetchedAt: now,
      raw: r,
    });
  }
  return out;
}
