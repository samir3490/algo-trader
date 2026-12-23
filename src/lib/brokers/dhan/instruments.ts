/**
 * Resolve NSE/BSE equity trading symbols → Dhan securityId.
 * Uses the public scrip master CSV (cached in-memory for the process lifetime).
 */

const SCRIP_MASTER_URL =
  "https://images.dhan.co/api-data/api-scrip-master.csv";

type InstrumentRow = {
  securityId: string;
  tradingSymbol: string;
  exchangeSegment: string;
  instrument: string;
};

let cache: Map<string, InstrumentRow> | null = null;
let cacheLoadedAt = 0;
let inflight: Promise<Map<string, InstrumentRow>> | null = null;
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

function cacheKey(symbol: string, exchangeSegment: string): string {
  return `${exchangeSegment}:${symbol.trim().toUpperCase()}`;
}

export function exchangeToDhanSegment(exchange?: string): string {
  const ex = (exchange || "NSE").trim().toUpperCase();
  if (ex === "BSE") return "BSE_EQ";
  return "NSE_EQ";
}

function parseScripMaster(text: string): Map<string, InstrumentRow> {
  const lines = text.split(/\r?\n/);
  if (lines.length < 2) throw new Error("Dhan scrip master empty");

  const header = lines[0].split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
  const idx = (name: string) =>
    header.findIndex((h) => h.toLowerCase() === name.toLowerCase());

  const iSec = idx("SEM_SMST_SECURITY_ID");
  const iSym = idx("SEM_TRADING_SYMBOL");
  const iExch = idx("SEM_EXM_EXCH_ID");
  const iSeg = idx("SEM_SEGMENT");
  const iInst = idx("SEM_INSTRUMENT_NAME");
  // Fallback column names used in some Dhan CSV variants
  const iSec2 = idx("SECURITY_ID");
  const iSym2 = idx("SYMBOL_NAME");
  const iExchSeg = idx("EXCH_ID");

  const map = new Map<string, InstrumentRow>();
  for (let li = 1; li < lines.length; li++) {
    const raw = lines[li];
    if (!raw?.trim()) continue;
    const cols = raw.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    const securityId = cols[iSec >= 0 ? iSec : iSec2] || "";
    const tradingSymbol = (cols[iSym >= 0 ? iSym : iSym2] || "").toUpperCase();
    if (!securityId || !tradingSymbol) continue;

    const exch = (cols[iExch >= 0 ? iExch : iExchSeg] || "").toUpperCase();
    const seg = (cols[iSeg] || "").toUpperCase();
    const instrument = (cols[iInst] || "").toUpperCase();

    let exchangeSegment = "";
    if (exch.includes("NSE") || seg.includes("NSE")) {
      if (instrument.includes("EQ") || seg.includes("E") || !instrument) {
        exchangeSegment = "NSE_EQ";
      }
    } else if (exch.includes("BSE") || seg.includes("BSE")) {
      if (instrument.includes("EQ") || seg.includes("E") || !instrument) {
        exchangeSegment = "BSE_EQ";
      }
    }
    if (!exchangeSegment) continue;

    // Prefer equity cash rows; first wins unless we already have one.
    const key = cacheKey(tradingSymbol, exchangeSegment);
    if (!map.has(key)) {
      map.set(key, {
        securityId,
        tradingSymbol,
        exchangeSegment,
        instrument,
      });
    }
  }
  return map;
}

/** Test helper — clears the in-memory scrip master. */
export function resetDhanScripMasterCacheForTests(): void {
  cache = null;
  cacheLoadedAt = 0;
  inflight = null;
}

async function loadScripMaster(): Promise<Map<string, InstrumentRow>> {
  const now = Date.now();
  if (cache && now - cacheLoadedAt < CACHE_TTL_MS) return cache;
  // NSE scans resolve hundreds of symbols at once. Share one 29 MB download
  // instead of letting every caller fetch and parse the master in parallel.
  if (inflight) return inflight;

  inflight = (async () => {
    const res = await fetch(SCRIP_MASTER_URL, {
      headers: { Accept: "text/csv" },
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`Dhan scrip master HTTP ${res.status}`);
    }
    const text = await res.text();
    const map = parseScripMaster(text);
    cache = map;
    cacheLoadedAt = Date.now();
    return map;
  })();

  try {
    return await inflight;
  } finally {
    inflight = null;
  }
}

export async function resolveDhanSecurityId(
  symbol: string,
  exchange?: string
): Promise<{ securityId: string; exchangeSegment: string } | null> {
  const segment = exchangeToDhanSegment(exchange);
  const sym = symbol.trim().toUpperCase();
  try {
    const map = await loadScripMaster();
    const row = map.get(cacheKey(sym, segment));
    if (!row) return null;
    return {
      securityId: row.securityId,
      exchangeSegment: row.exchangeSegment,
    };
  } catch (e) {
    console.error("Dhan instrument resolve failed:", e);
    return null;
  }
}
