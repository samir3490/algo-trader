import { NSE_EQ_FALLBACK } from "@/lib/universe/nse-eq-fallback";
import {
  sectorFromCompanyName,
  sectorFromNseIndustry,
} from "@/lib/universe/nse-sector";
import type { SectorId } from "@/lib/universe/sectors";

export interface NseEqInstrument {
  symbol: string;
  name: string;
  sector: SectorId | null;
}

const EQUITY_URL = "https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv";
const INDUSTRY_URLS = [
  "https://nsearchives.nseindia.com/content/indices/ind_niftytotalmarket_list.csv",
  "https://nsearchives.nseindia.com/content/indices/ind_niftymicrocap250_list.csv",
  "https://nsearchives.nseindia.com/content/indices/ind_niftysmallcap250list.csv",
  "https://nsearchives.nseindia.com/content/indices/ind_niftymidcap150list.csv",
];
const CACHE_MS = 12 * 60 * 60 * 1000;

let cache: { loadedAt: number; rows: NseEqInstrument[] } | null = null;
let inflight: Promise<NseEqInstrument[]> | null = null;
let fallbackCache: NseEqInstrument[] | null = null;

function fallbackRows(): NseEqInstrument[] {
  if (!fallbackCache) {
    fallbackCache = NSE_EQ_FALLBACK.map((row) => ({
      symbol: row.symbol,
      name: row.name,
      sector: (row.sector || null) as SectorId | null,
    }));
  }
  return fallbackCache;
}

function splitCsvLine(line: string): string[] {
  const cols: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      quoted = !quoted;
      continue;
    }
    if (ch === "," && !quoted) {
      cols.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cols.push(current.trim());
  return cols;
}

export function parseNseEquityCsv(text: string): Array<{
  symbol: string;
  name: string;
  series: string;
}> {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) return [];
  const header = splitCsvLine(lines[0]).map((h) => h.toUpperCase());
  const symbolIdx = header.findIndex((h) => h === "SYMBOL");
  const nameIdx = header.findIndex((h) => h === "NAME OF COMPANY");
  const seriesIdx = header.findIndex((h) => h === "SERIES");
  if (symbolIdx < 0 || seriesIdx < 0) return [];
  const rows: Array<{ symbol: string; name: string; series: string }> = [];
  for (const line of lines.slice(1)) {
    const cols = splitCsvLine(line);
    const symbol = (cols[symbolIdx] || "").trim().toUpperCase();
    const series = (cols[seriesIdx] || "").trim().toUpperCase();
    if (!symbol) continue;
    rows.push({
      symbol,
      name: (cols[nameIdx] || symbol).trim(),
      series,
    });
  }
  return rows;
}

function parseIndustryCsv(text: string): Map<string, string> {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  const out = new Map<string, string>();
  if (lines.length < 2) return out;
  const header = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const symbolIdx = header.findIndex((h) => h === "symbol");
  const industryIdx = header.findIndex((h) => h === "industry");
  if (symbolIdx < 0 || industryIdx < 0) return out;
  for (const line of lines.slice(1)) {
    const cols = splitCsvLine(line);
    const symbol = (cols[symbolIdx] || "").trim().toUpperCase();
    const industry = (cols[industryIdx] || "").trim();
    if (symbol && industry && !out.has(symbol)) out.set(symbol, industry);
  }
  return out;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      Accept: "text/csv",
      "User-Agent": "Mozilla/5.0 (compatible; AlgoTrader/1.0)",
    },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`NSE list HTTP ${res.status} for ${url}`);
  return res.text();
}

function buildRows(
  equity: Array<{ symbol: string; name: string; series: string }>,
  industryBySymbol: Map<string, string>
): NseEqInstrument[] {
  const seen = new Set<string>();
  const rows: NseEqInstrument[] = [];
  for (const item of equity) {
    if (item.series !== "EQ" || seen.has(item.symbol)) continue;
    seen.add(item.symbol);
    const industry = industryBySymbol.get(item.symbol) || "";
    const sector =
      sectorFromNseIndustry(industry, item.symbol) ??
      sectorFromCompanyName(item.name, item.symbol);
    rows.push({ symbol: item.symbol, name: item.name, sector });
  }
  rows.sort((a, b) => a.symbol.localeCompare(b.symbol));
  return rows;
}

export function getNseEqInstruments(): NseEqInstrument[] {
  return cache?.rows?.length ? cache.rows : fallbackRows();
}

export function getNseEqSymbols(): string[] {
  return getNseEqInstruments().map((row) => row.symbol);
}

let sectorIndex: { source: NseEqInstrument[]; bySymbol: Map<string, SectorId | null> } | null =
  null;

export function getNseEqSector(symbol: string): SectorId | null {
  const rows = getNseEqInstruments();
  if (!sectorIndex || sectorIndex.source !== rows) {
    sectorIndex = {
      source: rows,
      bySymbol: new Map(rows.map((row) => [row.symbol, row.sector])),
    };
  }
  return sectorIndex.bySymbol.get(symbol.trim().toUpperCase()) ?? null;
}

/** Load the NSE mainboard EQ list, falling back to the bundled snapshot. */
export async function ensureNseEquityUniverse(): Promise<NseEqInstrument[]> {
  const now = Date.now();
  if (cache && now - cache.loadedAt < CACHE_MS && cache.rows.length > 0) {
    return cache.rows;
  }
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const [equityText, ...industryTexts] = await Promise.all([
        fetchText(EQUITY_URL),
        ...INDUSTRY_URLS.map((url) => fetchText(url).catch(() => "")),
      ]);
      const equity = parseNseEquityCsv(equityText);
      const industryBySymbol = new Map<string, string>();
      for (const text of industryTexts) {
        if (!text) continue;
        for (const [symbol, industry] of parseIndustryCsv(text)) {
          if (!industryBySymbol.has(symbol)) industryBySymbol.set(symbol, industry);
        }
      }
      const rows = buildRows(equity, industryBySymbol);
      if (rows.length < 1000) throw new Error(`NSE EQ list too small (${rows.length})`);
      cache = { loadedAt: Date.now(), rows };
      return rows;
    } catch (error) {
      console.error("NSE EQ list refresh failed:", error);
      const rows = cache?.rows?.length ? cache.rows : fallbackRows();
      cache = { loadedAt: Date.now(), rows };
      return rows;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}
