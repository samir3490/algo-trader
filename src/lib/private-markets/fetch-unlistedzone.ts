import type { PrivateMarketItem } from "@/lib/private-markets/types";
import {
  parseOperatingMarginPct,
  parsePeerMarginGapPp,
  parseRevenueGrowthPct,
} from "@/lib/private-markets/parse-financials";

/** Prefer these when present on the list (governance / quality checks). */
const PRIORITY_SHARE_PATHS = [
  "/shares/polymatech-unlisted-shares",
  "/shares/onix-renewable-unlisted-shares-buy-sell-online",
  "/shares/mohan-meakin-limited-share-price-buy-sell-mohan-meakin-unlisted-shares",
];

function decodeHtml(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&#8217;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, "")
    .trim();
}

function slugToName(slug: string): string {
  return slug
    .replace(/^\/shares\//, "")
    .replace(/-share-price.*$/i, "")
    .replace(/-buy-sell.*$/i, "")
    .replace(/-unlisted-shares.*$/i, "")
    .replace(/-for-sale.*$/i, "")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function metricNum(html: string, label: string): number | undefined {
  const re = new RegExp(
    `class="l">${label}<\\/div>\\s*<div class="v num[^"]*">([\\s\\S]*?)<\\/div>`,
    "i"
  );
  const m = html.match(re);
  if (!m) return undefined;
  const raw = decodeHtml(m[1])
    .replace(/%/g, "")
    .replace(/,/g, "")
    .replace(/N\/A/gi, "")
    .replace(/—/g, "")
    .trim();
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function parsePatLatest(html: string): number | undefined {
  // First numeric PAT table cell after PAT header
  const m = html.match(
    /PAT<\/td>\s*<td class="num[^"]*">\s*(-?[\d,.]+|—)/i
  );
  if (!m || m[1].includes("—")) return undefined;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(n) ? n : undefined;
}

async function fetchShareDetail(
  path: string,
  now: string
): Promise<PrivateMarketItem | null> {
  const url = path.startsWith("http")
    ? path
    : `https://unlistedzone.com${path}`;
  const res = await fetch(url, {
    headers: {
      Accept: "text/html",
      "User-Agent":
        "Mozilla/5.0 (compatible; AlgoTraderResearch/1.0)",
    },
    cache: "no-store",
  });
  if (!res.ok) return null;
  const html = await res.text();
  const h1 = decodeHtml(
    html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || ""
  ).replace(/\s+/g, " ");
  const name =
    h1.replace(/\s*Unlisted Shares.*$/i, "").trim() ||
    slugToName(path);
  const nums = [...html.matchAll(/class="p num"[^>]*>[\s\S]*?([\d.]+)/g)].map(
    (m) => Number(m[1])
  );
  const price = nums.find((n) => n > 0) || 0;
  if (!name) return null;

  const pe = metricNum(html, "P/E ratio");
  const pb = metricNum(html, "P/B ratio");
  const roe = metricNum(html, "ROE");
  const roce = metricNum(html, "ROCE");
  const pat = parsePatLatest(html);
  const book = metricNum(html, "Book value");
  const revenueGrowthPct = parseRevenueGrowthPct(html);
  const operatingMarginPct = parseOperatingMarginPct(html);
  const peerMarginGapPp = parsePeerMarginGapPp(html);

  const id = `unlisted:uz:${path.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;
  const noteBits: string[] = [];
  if (book != null) noteBits.push(`Book value ₹${book}`);
  if (revenueGrowthPct != null) noteBits.push(`Rev YoY ${revenueGrowthPct}%`);
  if (operatingMarginPct != null) noteBits.push(`OPM ${operatingMarginPct}%`);
  if (peerMarginGapPp != null) {
    noteBits.push(
      peerMarginGapPp < 0
        ? `OPM ${Math.abs(peerMarginGapPp)}pp below peers`
        : `OPM ${peerMarginGapPp}pp above peers`
    );
  }

  return {
    id,
    name,
    kind: "unlisted",
    ...(price > 0
      ? {
          priceText: `₹ ${price}`,
          priceLow: price,
          priceHigh: price,
        }
      : {}),
    ...(pe != null ? { pe } : {}),
    ...(pb != null ? { pb } : {}),
    ...(roe != null ? { roe } : {}),
    ...(roce != null ? { roce } : {}),
    ...(pat != null ? { pat } : {}),
    ...(revenueGrowthPct != null ? { revenueGrowthPct } : {}),
    ...(operatingMarginPct != null ? { operatingMarginPct } : {}),
    ...(peerMarginGapPp != null ? { peerMarginGapPp } : {}),
    ...(noteBits.length ? { notes: noteBits.join(" · ") } : {}),
    sourceUrl: url,
    sourceName: "UnlistedZone",
    fetchedAt: now,
    ...(!noteBits.length && pe == null && roe == null
      ? { notes: "Limited public fundamentals on source page" }
      : {}),
  };
}

/**
 * UnlistedZone public /shares list + detail pages (price + ROE/PE/PB/PAT).
 */
export async function fetchUnlistedZoneItems(): Promise<PrivateMarketItem[]> {
  const now = new Date().toISOString();
  const listRes = await fetch("https://unlistedzone.com/shares", {
    headers: {
      Accept: "text/html",
      "User-Agent":
        "Mozilla/5.0 (compatible; AlgoTraderResearch/1.0)",
    },
    cache: "no-store",
  });
  if (!listRes.ok) throw new Error(`UnlistedZone /shares HTTP ${listRes.status}`);
  const listHtml = await listRes.text();
  const hrefs = [
    ...new Set(
      [...listHtml.matchAll(/href="(\/shares\/[^"#?]+)"/g)].map((m) => m[1])
    ),
  ];

  const homeRes = await fetch("https://unlistedzone.com/", {
    headers: {
      Accept: "text/html",
      "User-Agent":
        "Mozilla/5.0 (compatible; AlgoTraderResearch/1.0)",
    },
    cache: "no-store",
  });
  if (homeRes.ok) {
    const home = await homeRes.text();
    for (const m of home.matchAll(
      /<a class="memo-row" href="(\/shares\/[^"]+)"/gi
    )) {
      if (!hrefs.includes(m[1])) hrefs.unshift(m[1]);
    }
  }

  for (const p of [...PRIORITY_SHARE_PATHS].reverse()) {
    const idx = hrefs.indexOf(p);
    if (idx >= 0) hrefs.splice(idx, 1);
    hrefs.unshift(p);
  }
  hrefs.splice(40);

  const out: PrivateMarketItem[] = [];
  const concurrency = 4;
  for (let i = 0; i < hrefs.length; i += concurrency) {
    const batch = hrefs.slice(i, i + concurrency);
    const part = await Promise.all(
      batch.map((p) => fetchShareDetail(p, now).catch(() => null))
    );
    for (const item of part) {
      if (item) out.push(item);
    }
  }
  return out;
}
