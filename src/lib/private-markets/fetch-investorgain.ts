import type { PrivateMarketItem } from "@/lib/private-markets/types";

function stripTags(s: string): string {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&#8377;/g, "₹")
    .replace(/&#\d+;/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function num(v: unknown): number | undefined {
  if (v == null) return undefined;
  const s = String(v)
    .replace(/,/g, "")
    .replace(/₹/g, "")
    .replace(/Cr\.?/gi, "")
    .replace(/x/gi, "")
    .replace(/--/g, "")
    .replace(/%/g, "")
    .trim();
  if (!s || s === "-" || s === "N/A") return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

function parseSizeCr(text: string): number | undefined {
  const m = stripTags(text).match(/([\d.]+)\s*Cr/i);
  return m ? num(m[1]) : num(text);
}

function fireCount(html: string): number | undefined {
  const n = (html.match(/&#128293;/g) || []).length;
  return n > 0 ? n : undefined;
}

function reportUrl(reportId: number): string {
  const year = new Date().getFullYear();
  const month = new Date().getMonth() + 1;
  const fyStart = month >= 4 ? year : year - 1;
  const fy = `${fyStart}-${String(fyStart + 1).slice(-2)}`;
  return `https://webnodejs.investorgain.com/cloud/v2/report/data-read/${reportId}/1/8/${year}/${fy}/0/all`;
}

async function fetchReport(reportId: number): Promise<Record<string, unknown>[]> {
  const res = await fetch(reportUrl(reportId), {
    headers: {
      Accept: "application/json",
      "User-Agent":
        "Mozilla/5.0 (compatible; AlgoTraderResearch/1.0)",
      Referer: "https://www.investorgain.com/",
    },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`InvestorGain HTTP ${res.status}`);
  const data = (await res.json()) as { reportTableData?: unknown };
  return Array.isArray(data.reportTableData)
    ? (data.reportTableData as Record<string, unknown>[])
    : [];
}

/**
 * IPO GMP + fundamentals from InvestorGain public JSON feed (report 331).
 * GMP is unofficial grey-market data — not SEBI/exchange recognised.
 */
export async function fetchInvestorGainIpoItems(): Promise<PrivateMarketItem[]> {
  const now = new Date().toISOString();
  const rows = await fetchReport(331);
  const out: PrivateMarketItem[] = [];

  for (const row of rows) {
    const name = String(row["~ipo_name"] || "").trim();
    if (!name) continue;
    const statusCode = String(row["~ipo_status1"] || "").toUpperCase();
    const status =
      statusCode === "O"
        ? "Open"
        : statusCode === "U"
          ? "Upcoming"
          : statusCode === "C"
            ? "Closed"
            : statusCode === "L"
              ? "Listed"
              : statusCode || undefined;
    const category = String(row["~IPO_Category"] || row["~ipo_category1"] || "");
    const price = num(row["Price (₹)"]);
    const gmp = num(row["~max_gmp1"]);
    const gmpPct = num(row["~gmp_percent_calc"]);
    const pe = num(row["~P/E"]);
    const lot = num(row.Lot);
    const sub = num(row.Sub);
    const sizeCr = parseSizeCr(String(row["IPO Size"] || ""));
    const folder = String(row["~urlrewrite_folder_name"] || "");
    const sourceUrl = folder
      ? `https://www.investorgain.com${folder}`
      : "https://www.investorgain.com/report/live-ipo-gmp/331/ipo/";

    out.push({
      id: `ipo:ig:${String(row["~id"] || name.toLowerCase().replace(/\s+/g, "-"))}`,
      name,
      kind: "ipo",
      segment: category.includes("SME") ? "SME" : "Mainboard",
      ...(price != null && price > 0
        ? {
            priceText: `₹ ${price}`,
            priceHigh: price,
            priceLow: price,
          }
        : {}),
      ...(gmp != null ? { gmp } : {}),
      ...(gmpPct != null ? { gmpPct } : {}),
      ...(pe != null ? { pe } : {}),
      ...(lot != null ? { lotSize: lot } : {}),
      ...(sub != null ? { subscriptionTimes: sub } : {}),
      ...(sizeCr != null ? { issueSizeCr: sizeCr } : {}),
      openDate: stripTags(String(row.Open || row["~Srt_Open"] || "")),
      closeDate: stripTags(String(row.Close || row["~Srt_Close"] || "")),
      listingDate: stripTags(String(row.Listing || row["~Str_Listing"] || "")),
      ...(fireCount(String(row["&#128293;Rating"] || "")) != null
        ? { fireRating: fireCount(String(row["&#128293;Rating"] || "")) }
        : {}),
      ...(status ? { status } : {}),
      stage: category,
      sourceUrl,
      sourceName: "InvestorGain",
      fetchedAt: now,
      notes: "GMP is unofficial grey-market premium — not exchange data",
      raw: row,
    });
  }
  return out;
}

/** Normalize company name for merging NSE ↔ InvestorGain rows. */
export function normalizeCompanyKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(limited|ltd|ipo|sme|bse|nse)\b/g, "")
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}
