import type { PrivateMarketItem } from "@/lib/private-markets/types";

export interface GovernanceHit {
  source: "SEBI" | "NSE";
  title: string;
  url: string;
  date?: string;
}

const SEBI_RSS_URL = "https://www.sebi.gov.in/sebirss.xml";

/** Securities-adverse language only — skips routine Form-C / GST noise. */
const NSE_ADVERSE_RE =
  /\b(forensic\s+audit|corporate\s+governance|show[\s-]?cause|sebi\s+(?:order|interim|penalty|ban|notice|direction)|adjudicat(?:ion|ing)\s+order|settlement\s+order(?:\s+in\s+the\s+matter)?|fraud(?:ulent|s)?\b|vanishing\s+company|insider\s+trading\s+(?:violation|charge|allegation|case)|prohibit(?:ion|ed)\s+from\s+(?:buying|selling|dealing|accessing)|debar(?:red|ment)|restraining\s+order|investigation\s+by\s+sebi|sfio|enforcement\s+directorate|wilful\s+defaulter)\b/i;

const NAME_STOP = new Set([
  "limited",
  "ltd",
  "private",
  "pvt",
  "india",
  "the",
  "and",
  "of",
  "company",
  "co",
  "llp",
  "plc",
  "ipo",
  "sme",
]);

function decodeXml(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();
}

/** Distinctive tokens used to match a company against free text. */
export function companyMatchTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 4 && !NAME_STOP.has(t));
}

/** True when the company is clearly mentioned in title/body text. */
export function companyMentionedIn(text: string, companyName: string): boolean {
  const hay = text.toLowerCase();
  const tokens = companyMatchTokens(companyName);
  if (tokens.length === 0) {
    const compact = companyName
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    if (compact.length < 3) return false;
    return new RegExp(`\\b${compact}\\b`, "i").test(hay);
  }
  const phrase = tokens.join(" ");
  if (phrase.length >= 5 && hay.includes(phrase)) return true;
  // Require every distinctive token (word-boundary) to limit false positives
  return tokens.every((tok) => new RegExp(`\\b${tok}\\b`, "i").test(hay));
}

export function isNseAdverseText(text: string): boolean {
  return NSE_ADVERSE_RE.test(text || "");
}

interface SebiRssItem {
  title: string;
  link: string;
  pubDate?: string;
  description?: string;
}

export function parseSebiRss(xml: string): SebiRssItem[] {
  const out: SebiRssItem[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const block = m[1];
    const title = decodeXml(
      block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || ""
    );
    const link = decodeXml(
      block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || ""
    );
    const pubDate = decodeXml(
      block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || ""
    );
    const description = decodeXml(
      block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || ""
    );
    if (title && link) {
      out.push({
        title,
        link,
        ...(pubDate ? { pubDate } : {}),
        ...(description ? { description } : {}),
      });
    }
  }
  return out;
}

async function fetchSebiRss(): Promise<SebiRssItem[]> {
  const res = await fetch(SEBI_RSS_URL, {
    headers: {
      Accept: "application/rss+xml, application/xml, text/xml, */*",
      "User-Agent":
        "Mozilla/5.0 (compatible; AlgoTraderResearch/1.0; +research)",
    },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`SEBI RSS HTTP ${res.status}`);
  return parseSebiRss(await res.text());
}

interface NseAnnouncement {
  symbol?: string;
  sm_name?: string;
  desc?: string;
  attchmntText?: string;
  attchmntFile?: string;
  an_dt?: string;
}

async function nseGetJson(
  url: string,
  cookieJar: string[],
  referer: string
): Promise<{ json: unknown; cookies: string[] }> {
  const headers: Record<string, string> = {
    Accept: "application/json, text/plain, */*",
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    Referer: referer,
  };
  if (cookieJar.length) headers.Cookie = cookieJar.join("; ");
  const res = await fetch(url, { headers, cache: "no-store" });
  const next = [...cookieJar];
  const setCookies =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [];
  for (const c of setCookies) {
    const nv = c.split(";")[0];
    const name = nv.split("=")[0];
    const idx = next.findIndex((x) => x.startsWith(`${name}=`));
    if (idx >= 0) next[idx] = nv;
    else next.push(nv);
  }
  if (!res.ok) throw new Error(`NSE HTTP ${res.status} for ${url}`);
  return { json: await res.json(), cookies: next };
}

async function fetchNseRecentAnnouncements(): Promise<NseAnnouncement[]> {
  let jar: string[] = [];
  // Warm session via a known-good public JSON endpoint
  const warm = await nseGetJson(
    "https://www.nseindia.com/api/ipo-current-issue",
    jar,
    "https://www.nseindia.com/market-data/all-upcoming-issues-ipo"
  );
  jar = warm.cookies;
  await new Promise((r) => setTimeout(r, 400));
  const ann = await nseGetJson(
    "https://www.nseindia.com/api/corporate-announcements?index=equities",
    jar,
    "https://www.nseindia.com/companies-listing/corporate-filings-announcements"
  );
  return Array.isArray(ann.json) ? (ann.json as NseAnnouncement[]) : [];
}

function hitNote(hit: GovernanceHit): string {
  const short =
    hit.title.length > 140 ? `${hit.title.slice(0, 137)}…` : hit.title;
  if (hit.source === "SEBI") {
    return `SEBI order / enforcement: ${short} (${hit.url})`;
  }
  return `NSE filing (governance/regulatory): ${short} (${hit.url})`;
}

/** Match SEBI RSS + adverse NSE filings to a company name. */
export function matchGovernanceHitsForName(
  companyName: string,
  sebi: SebiRssItem[],
  nse: NseAnnouncement[],
  opts?: { symbol?: string }
): GovernanceHit[] {
  const hits: GovernanceHit[] = [];

  for (const item of sebi) {
    const blob = `${item.title} ${item.description || ""}`;
    if (!companyMentionedIn(blob, companyName)) continue;
    hits.push({
      source: "SEBI",
      title: item.title,
      url: item.link,
      ...(item.pubDate ? { date: item.pubDate } : {}),
    });
    if (hits.length >= 2) break;
  }

  const sym = (opts?.symbol || "").toUpperCase();
  for (const row of nse) {
    const text = `${row.desc || ""} ${row.attchmntText || ""} ${row.sm_name || ""}`;
    if (!isNseAdverseText(text)) continue;
    const nameHit =
      companyMentionedIn(text, companyName) ||
      (row.sm_name ? companyMentionedIn(row.sm_name, companyName) : false) ||
      (sym && row.symbol && row.symbol.toUpperCase() === sym);
    if (!nameHit) continue;
    const title = (row.attchmntText || row.desc || row.sm_name || "NSE filing").trim();
    const url =
      row.attchmntFile ||
      `https://www.nseindia.com/companies-listing/corporate-filings-announcements`;
    hits.push({
      source: "NSE",
      title,
      url,
      ...(row.an_dt ? { date: row.an_dt } : {}),
    });
    if (hits.filter((h) => h.source === "NSE").length >= 2) break;
  }

  // Dedupe by URL
  const seen = new Set<string>();
  return hits.filter((h) => {
    if (seen.has(h.url)) return false;
    seen.add(h.url);
    return true;
  });
}

/**
 * Attach SEBI RSS + adverse NSE announcement hits onto item notes.
 * Soft-fails per source; never invents hits.
 */
export async function enrichItemsWithGovernanceSignals(
  items: PrivateMarketItem[]
): Promise<{ items: PrivateMarketItem[]; sources: string[]; errors: string[] }> {
  const sources: string[] = [];
  const errors: string[] = [];
  let sebi: SebiRssItem[] = [];
  let nse: NseAnnouncement[] = [];

  try {
    sebi = await fetchSebiRss();
    sources.push("SEBI RSS");
  } catch (e) {
    errors.push(`SEBI RSS: ${e instanceof Error ? e.message : "fetch failed"}`);
  }

  try {
    nse = await fetchNseRecentAnnouncements();
    sources.push("NSE announcements");
  } catch (e) {
    errors.push(
      `NSE announcements: ${e instanceof Error ? e.message : "fetch failed"}`
    );
  }

  if (!sebi.length && !nse.length) {
    return { items, sources, errors };
  }

  const out = items.map((item) => {
    const hits = matchGovernanceHitsForName(item.name, sebi, nse, {
      symbol: item.symbol,
    });
    if (!hits.length) return item;
    const noteBits = hits.map(hitNote);
    const notes = [item.notes, ...noteBits].filter(Boolean).join(" · ");
    return {
      ...item,
      notes,
      raw: {
        ...(item.raw || {}),
        governanceHits: hits,
      },
    };
  });

  return { items: out, sources, errors };
}
