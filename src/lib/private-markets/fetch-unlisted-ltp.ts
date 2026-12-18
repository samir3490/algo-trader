/**
 * Pull a single UnlistedZone (or similar) share-page LTP from public HTML.
 * Returns null when the page cannot be parsed — never invents a price.
 */
export async function fetchUnlistedPageLtp(
  sourceUrl: string
): Promise<{ ltp: number; fetchedAt: string } | null> {
  if (!sourceUrl || !/^https?:\/\//i.test(sourceUrl)) return null;
  try {
    const res = await fetch(sourceUrl, {
      headers: {
        Accept: "text/html",
        "User-Agent": "Mozilla/5.0 (compatible; AlgoTraderResearch/1.0)",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const nums = [...html.matchAll(/class="p num"[^>]*>[\s\S]*?([\d.]+)/g)].map(
      (m) => Number(m[1])
    );
    const ltp = nums.find((n) => Number.isFinite(n) && n > 0);
    if (ltp == null) return null;
    return { ltp, fetchedAt: new Date().toISOString() };
  } catch {
    return null;
  }
}
