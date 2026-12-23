import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import type { PaperTradingState } from "@/lib/firebase";
import type { BrokerLot } from "@/lib/live-trading/broker-lots";
import { calendarActionsForSymbols } from "@/lib/corporate-actions/calendar";
import {
  applyCorporateActionsToPaperState,
  adjustPeakMapForRatio,
} from "@/lib/corporate-actions/adjust";
import {
  buildBrokerAction,
  buildGapAction,
  dayChangePercent,
} from "@/lib/corporate-actions/detect";
import {
  loadCorporateActionEvents,
  markCorporateActionsApplied,
  saveCorporateActionEvents,
} from "@/lib/corporate-actions/store";
import type { CorporateActionEvent } from "@/lib/corporate-actions/types";
import type { DhanCredentials } from "@/lib/brokers/dhan/client";
import { loadDhanQuoteCreds } from "@/lib/market-data/dhan-quote-creds";
import { prefetchDhanQuotes } from "@/lib/market-data/dhan-quotes";
import { resolveLiveQuote } from "@/lib/market-data/resolve-live-quote";

function symKey(symbol: string, exchange?: string): string {
  return `${symbol.trim().toUpperCase()}:${(exchange || "NSE").trim().toUpperCase()}`;
}

function mergeEvents(events: CorporateActionEvent[]): CorporateActionEvent[] {
  const map = new Map<string, CorporateActionEvent>();
  for (const e of events) {
    const key = `${e.symbol}_${e.effectiveDateIST}_${e.ratio}`;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, e);
      continue;
    }
    // Prefer broker > calendar > price_gap; keep applied flags.
    const rank = (s: string) =>
      s === "broker" ? 3 : s === "calendar" ? 2 : s === "price_gap" ? 1 : 0;
    const better = rank(e.source) >= rank(prev.source) ? e : prev;
    map.set(key, {
      ...better,
      appliedPaper: Boolean(prev.appliedPaper || e.appliedPaper),
      appliedLive: Boolean(prev.appliedLive || e.appliedLive),
      note: better.note || prev.note || e.note,
    });
  }
  return [...map.values()];
}

async function detectGapActionsForHoldings(
  rows: { symbol: string; exchange: string; ltp: number }[],
  now: Date,
  dhan?: DhanCredentials | null
): Promise<{
  actions: CorporateActionEvent[];
  dayChangeBySymbol: Record<string, number>;
}> {
  const out: CorporateActionEvent[] = [];
  const dayChangeBySymbol: Record<string, number> = {};
  const slice = rows.slice(0, 40);
  await prefetchDhanQuotes(
    dhan,
    slice.map((row) => ({ symbol: row.symbol, exchange: row.exchange || "NSE" }))
  );
  for (const row of slice) {
    if (!(row.ltp > 0)) continue;
    try {
      const q = await resolveLiveQuote(
        row.symbol,
        row.exchange || "NSE",
        null,
        dhan
      );
      if (!q?.close || !q.lastPrice) continue;
      const sym = row.symbol.trim().toUpperCase();
      dayChangeBySymbol[sym] = dayChangePercent(q.close, q.lastPrice);
      const action = buildGapAction({
        symbol: row.symbol,
        exchange: row.exchange,
        previousClose: q.close,
        ltp: q.lastPrice,
        now,
      });
      if (action) out.push(action);
    } catch {
      /* ignore quote failures */
    }
  }
  return { actions: out, dayChangeBySymbol };
}

function detectBrokerActions(
  paperState: PaperTradingState,
  brokerLots: BrokerLot[],
  now: Date
): CorporateActionEvent[] {
  if (!brokerLots.length) return [];
  const lotBySym = new Map(
    brokerLots.map((l) => [l.symbol.trim().toUpperCase(), l])
  );
  const out: CorporateActionEvent[] = [];

  const openPositions = (paperState.positions ?? []).filter(
    (p) =>
      p.state !== "CLOSED" &&
      p.state !== "CANCELLED" &&
      (p.quantity ?? 0) > 0
  );

  for (const p of openPositions) {
    const lot = lotBySym.get(p.symbol.trim().toUpperCase());
    if (!lot) continue;
    const action = buildBrokerAction({
      symbol: p.symbol,
      exchange: p.exchange || lot.exchange,
      storedQty: p.quantity,
      storedAvg: p.entryPrice,
      brokerQty: lot.qty,
      brokerAvg: lot.avgPrice,
      now,
    });
    if (action) out.push(action);
  }

  // Also compare aggregated paper holdings when positions missing.
  for (const h of paperState.holdings ?? []) {
    if ((h.qty ?? 0) <= 0) continue;
    const sym = h.symbol.trim().toUpperCase();
    if (out.some((e) => e.symbol === sym)) continue;
    const lot = lotBySym.get(sym);
    if (!lot) continue;
    const action = buildBrokerAction({
      symbol: h.symbol,
      exchange: h.exchange || lot.exchange,
      storedQty: h.qty,
      storedAvg: h.avgPrice,
      brokerQty: lot.qty,
      brokerAvg: lot.avgPrice,
      now,
    });
    if (action) out.push(action);
  }

  return out;
}

export interface CorporateActionSyncResult {
  paperState: PaperTradingState;
  paperApplied: CorporateActionEvent[];
  livePeaks: Record<string, number>;
  livePeaksChanged: boolean;
  liveApplied: CorporateActionEvent[];
  detected: CorporateActionEvent[];
  /** Day change % vs previous close — for risk gap guard. */
  dayChangeBySymbol: Record<string, number>;
}

/**
 * Detect CAs (calendar + broker holdings + price gap), persist for reuse,
 * apply pending adjustments to paper books and live trail peaks.
 * Live broker lots already carry post-CA qty/avg — peaks/paper still need fixing.
 */
export async function syncCorporateActions(input: {
  db: Firestore;
  userId: string;
  paperState: PaperTradingState;
  brokerLots?: BrokerLot[];
  livePeaks?: Record<string, number>;
  now?: Date;
}): Promise<CorporateActionSyncResult> {
  const now = input.now ?? new Date();
  const symbols = new Set<string>();
  for (const h of input.paperState.holdings ?? []) {
    if ((h.qty ?? 0) > 0) symbols.add(h.symbol.toUpperCase());
  }
  for (const p of input.paperState.positions ?? []) {
    if (
      p.state !== "CLOSED" &&
      p.state !== "CANCELLED" &&
      (p.quantity ?? 0) > 0
    ) {
      symbols.add(p.symbol.toUpperCase());
    }
  }
  for (const lot of input.brokerLots ?? []) {
    if (lot.qty > 0) symbols.add(lot.symbol.toUpperCase());
  }

  const stored = await loadCorporateActionEvents(input.db, input.userId);
  const calendar = calendarActionsForSymbols(symbols, { now });
  const broker = detectBrokerActions(
    input.paperState,
    input.brokerLots ?? [],
    now
  );

  const gapCandidates: { symbol: string; exchange: string; ltp: number }[] = [];
  for (const h of input.paperState.holdings ?? []) {
    if ((h.qty ?? 0) > 0 && h.ltp > 0) {
      gapCandidates.push({
        symbol: h.symbol,
        exchange: h.exchange || "NSE",
        ltp: h.ltp,
      });
    }
  }
  for (const lot of input.brokerLots ?? []) {
    if (lot.qty > 0 && lot.ltp > 0) {
      const key = symKey(lot.symbol, lot.exchange);
      if (!gapCandidates.some((g) => symKey(g.symbol, g.exchange) === key)) {
        gapCandidates.push({
          symbol: lot.symbol,
          exchange: lot.exchange,
          ltp: lot.ltp,
        });
      }
    }
  }
  const dhanQuotes = await loadDhanQuoteCreds(input.userId);
  const gapResult = await detectGapActionsForHoldings(
    gapCandidates,
    now,
    dhanQuotes
  );
  const gap = gapResult.actions;

  const detected = mergeEvents([...stored, ...calendar, ...broker, ...gap]);
  await saveCorporateActionEvents(input.db, input.userId, detected);

  // Paper: apply events not yet appliedPaper.
  const pendingPaper = detected.filter((e) => !e.appliedPaper);
  const paperResult = applyCorporateActionsToPaperState(
    input.paperState,
    pendingPaper
  );
  if (paperResult.applied.length) {
    await markCorporateActionsApplied(
      input.db,
      input.userId,
      paperResult.applied,
      "paper"
    );
  }

  // Live peaks: divide by ratio for events not yet appliedLive.
  let livePeaks = { ...(input.livePeaks ?? {}) };
  let livePeaksChanged = false;
  const liveApplied: CorporateActionEvent[] = [];
  const pendingLive = detected.filter((e) => !e.appliedLive);
  for (const e of pendingLive) {
    const res = adjustPeakMapForRatio(livePeaks, e.symbol, e.ratio);
    if (res.changed) {
      livePeaks = res.peaks;
      livePeaksChanged = true;
    }
    // Mark applied even if no peak existed — avoids reprocessing.
    liveApplied.push({ ...e, appliedLive: true });
  }
  if (liveApplied.length) {
    await markCorporateActionsApplied(
      input.db,
      input.userId,
      liveApplied,
      "live"
    );
  }

  if (livePeaksChanged) {
    await input.db.doc(`users/${input.userId}/data/liveTrading`).set(
      {
        algoPeakPrices: livePeaks,
        algoPeaksUpdatedAt: FieldValue.serverTimestamp(),
        algoPeaksCaAdjustedAt: now.toISOString(),
      },
      { merge: true }
    );
  }

  return {
    paperState: paperResult.state,
    paperApplied: paperResult.applied,
    livePeaks,
    livePeaksChanged,
    liveApplied,
    detected,
    dayChangeBySymbol: gapResult.dayChangeBySymbol,
  };
}
