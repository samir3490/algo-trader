import type { PrivateMarketItem } from "@/lib/private-markets/types";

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
  const id = `unlisted:uz:${path.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;
  return {
    id,
    name,
    kind: "unlisted",
    priceText: price > 0 ? `₹ ${price}` : undefined,
    priceLow: price > 0 ? price : undefined,
    priceHigh: price > 0 ? price : undefined,
    sourceUrl: url,
    sourceName: "UnlistedZone",
    fetchedAt: now,
    notes: "Indicative dealer quote — not an offer to deal",
  };
}

/**
 * UnlistedZone public /shares list + detail pages (daily snapshot).
 * Indicative prices only.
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
  ].slice(0, 40);

  // Also homepage memo cards (today's indicative strip)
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
