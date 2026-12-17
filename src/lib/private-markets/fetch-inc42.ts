import type { PrivateMarketItem } from "@/lib/private-markets/types";

function stripHtml(s: string): string {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&#8217;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * IPO / listing related buzz from INC42 WordPress public API.
 */
export async function fetchInc42IpoNews(): Promise<PrivateMarketItem[]> {
  const now = new Date().toISOString();
  const queries = ["IPO", "unlisted", "listing"];
  const out: PrivateMarketItem[] = [];
  const seen = new Set<number>();

  for (const q of queries) {
    const url = `https://inc42.com/wp-json/wp/v2/posts?search=${encodeURIComponent(q)}&per_page=8&_fields=id,date,title,link,excerpt`;
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) continue;
    const posts = (await res.json()) as Array<Record<string, unknown>>;
    for (const p of posts) {
      const idNum = Number(p.id);
      if (!idNum || seen.has(idNum)) continue;
      seen.add(idNum);
      const titleObj = p.title as { rendered?: string } | undefined;
      const excerptObj = p.excerpt as { rendered?: string } | undefined;
      const title = stripHtml(String(titleObj?.rendered || ""));
      if (!title) continue;
      const link = String(p.link || "https://inc42.com/");
      out.push({
        id: `news:inc42:${idNum}`,
        name: title,
        kind: "news",
        openDate: String(p.date || "").slice(0, 10),
        sourceUrl: link,
        sourceName: "INC42",
        fetchedAt: now,
        notes: stripHtml(String(excerptObj?.rendered || "")).slice(0, 220),
      });
    }
  }
  return out;
}
