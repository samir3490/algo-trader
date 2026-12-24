import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminFirestore, isFirebaseAdminConfigured } from "@/lib/firebase-admin";
import {
  listStrategyUserIds,
  loadPaperStateAdmin,
  loadUserSettingsAdmin,
} from "@/lib/compliance/admin-data";
import { persistPaperStateAdmin } from "@/lib/compliance/paper-persist";
import { resolveAutomationSettings } from "@/lib/settings/automation-settings";
import { ensurePositions, getOpenPositions } from "@/lib/portfolio/position-manager";
import type { PaperPosition } from "@/lib/portfolio/types";
import {
  applyPaperRiskExits,
  evaluatePositionRiskExit,
  isPeakStuckAtEntry,
  peakProfitPercent,
  repairStalePeaksFromYahooHistory,
  resolveTrailingStopPercent,
  trailingArmThresholdPercent,
} from "@/lib/risk/paper-risk-guard";
import { DEFAULT_SETTINGS } from "@/lib/firebase";
import { normalizeAppSettings } from "@/lib/settings/normalize-settings";
import { loadServerQuoteCreds } from "@/lib/market-data/server-quote-creds";
import { resolveLiveQuote } from "@/lib/market-data/resolve-live-quote";
import { isExecutableQuoteSource } from "@/lib/market-data/resolve-execution-price";
import { fetchYahooHistory } from "@/lib/market-data/history";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

function authorizeCron(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const auth = request.headers.get("authorization")?.trim() ?? "";
  const token = auth.startsWith("Bearer ")
    ? auth.slice("Bearer ".length).trim()
    : auth;
  return token === secret;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Audit trailing-stop state for open paper positions (esp. HCLTECH). */
export async function GET(request: NextRequest) {
  if (!authorizeCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json({ ok: false, error: "Firebase not configured" }, { status: 503 });
  }

  const focus = (request.nextUrl.searchParams.get("symbol") || "HCLTECH").toUpperCase();
  const doRepair = request.nextUrl.searchParams.get("repair") === "1";
  const db = getAdminFirestore();
  const userIds = await listStrategyUserIds(db);
  const users = [];

  for (const userId of userIds) {
    const [settingsRaw, paperRaw] = await Promise.all([
      loadUserSettingsAdmin(db, userId),
      loadPaperStateAdmin(db, userId),
    ]);
    const settings = resolveAutomationSettings(settingsRaw, "paper");
    let paper = ensurePositions(paperRaw);
    let open = getOpenPositions(paper);
    let repairedCount = 0;
    let repairPersisted = false;

    let repairExits: { symbol: string; reason: string; message: string }[] = [];
    if (doRepair && open.length) {
      const repaired = await repairStalePeaksFromYahooHistory(
        open,
        fetchYahooHistory
      );
      repairedCount = repaired.repaired;
      const byId = new Map(repaired.positions.map((p) => [p.id, p]));
      const quoteCreds = await loadServerQuoteCreds(userId);
      // Refresh LTP so the trail check uses the latest price vs recovered peak.
      const withLtp: PaperPosition[] = [];
      const freshPriceSymbols = new Set<string>();
      for (const p of repaired.positions) {
        let ltp = p.ltp;
        try {
          const q = await resolveLiveQuote(
            p.symbol,
            p.exchange || "NSE",
            quoteCreds.kite,
            quoteCreds.dhan
          );
          if (q?.lastPrice && q.lastPrice > 0 && isExecutableQuoteSource(q.source)) {
            ltp = q.lastPrice;
            freshPriceSymbols.add(p.symbol.trim().toUpperCase());
          }
        } catch {
          /* keep */
        }
        withLtp.push({
          ...p,
          ltp,
          peakPrice: Math.max(p.peakPrice ?? p.entryPrice, ltp),
        });
      }
      paper = {
        ...paper,
        positions: (paper.positions ?? []).map((p) => {
          const next = withLtp.find((x) => x.id === p.id);
          return next ?? byId.get(p.id) ?? p;
        }),
        holdings: (paper.holdings ?? []).map((h) => {
          const match = withLtp.find(
            (p) =>
              p.symbol.toUpperCase() === h.symbol.toUpperCase() &&
              (p.exchange || "NSE").toUpperCase() ===
                (h.exchange || "NSE").toUpperCase()
          );
          return match ? { ...h, ltp: match.ltp } : h;
        }),
      };
      const exitSettings = normalizeAppSettings({
        ...DEFAULT_SETTINGS,
        ...settingsRaw,
        ...settings,
      });
      const applied = applyPaperRiskExits(
        paper,
        exitSettings,
        new Date(),
        undefined,
        freshPriceSymbols
      );
      paper = applied.state;
      repairExits = applied.exits.map((e) => ({
        symbol: e.symbol,
        reason: e.reason,
        message: e.message,
      }));
      repairedCount = Math.max(repairedCount, repaired.repaired);
      const saved = await persistPaperStateAdmin(db, userId, paper);
      repairPersisted = saved.ok;
      open = getOpenPositions(ensurePositions(paper));
    }

    const rows = [];
    for (const pos of open) {
      const entry = pos.entryPrice;
      const storedPeak = pos.peakPrice ?? entry;
      const storedLtp = pos.ltp;
      const quoteCreds = await loadServerQuoteCreds(userId);
      const liveQuote = await resolveLiveQuote(
        pos.symbol,
        pos.exchange || "NSE",
        quoteCreds.kite,
        quoteCreds.dhan
      );
      const liveLtp =
        liveQuote?.lastPrice && isExecutableQuoteSource(liveQuote.source)
          ? liveQuote.lastPrice
          : storedLtp;
      const dayHigh = liveQuote?.high && liveQuote.high > 0 ? liveQuote.high : liveLtp;

      let histHigh: number | null = null;
      if (pos.symbol.toUpperCase() === focus || isPeakStuckAtEntry(pos)) {
        try {
          const bars = await fetchYahooHistory(
            pos.symbol,
            pos.exchange || "NSE",
            "Day"
          );
          const entryMs = pos.entryTime ? Date.parse(pos.entryTime) : NaN;
          const fromMs = Number.isFinite(entryMs)
            ? entryMs - 24 * 60 * 60 * 1000
            : 0;
          let maxH = 0;
          for (const b of bars) {
            const t = b.date?.getTime?.() ?? 0;
            if (fromMs > 0 && t < fromMs) continue;
            if (b.high > maxH) maxH = b.high;
          }
          histHigh = maxH > 0 ? maxH : null;
        } catch {
          histHigh = null;
        }
      }

      const recoveredPeak = Math.max(
        storedPeak,
        liveLtp,
        dayHigh,
        histHigh ?? 0
      );
      const peakForStored = Math.max(storedPeak, storedLtp);
      const peakForLive = Math.max(storedPeak, liveLtp);
      const trailPct = resolveTrailingStopPercent(
        { entryPrice: entry, ltp: storedLtp, peakPrice: storedPeak },
        settings
      );
      const trailPctRecovered = resolveTrailingStopPercent(
        { entryPrice: entry, ltp: liveLtp, peakPrice: recoveredPeak },
        settings
      );
      const floorStored = peakForStored * (1 - trailPct / 100);
      const floorLive = peakForLive * (1 - trailPct / 100);
      const floorRecovered = recoveredPeak * (1 - trailPctRecovered / 100);
      const signalStored = evaluatePositionRiskExit(pos, settingsRaw);
      const signalLive = evaluatePositionRiskExit(
        { ...pos, ltp: liveLtp, peakPrice: Math.max(storedPeak, liveLtp) },
        settingsRaw
      );
      const signalRecovered = evaluatePositionRiskExit(
        { ...pos, ltp: liveLtp, peakPrice: recoveredPeak },
        settingsRaw
      );

      const pnlStored =
        entry > 0 && storedLtp > 0 ? ((storedLtp - entry) / entry) * 100 : 0;
      const pnlLive =
        entry > 0 && liveLtp > 0 ? ((liveLtp - entry) / entry) * 100 : 0;
      const peakPct = peakProfitPercent({
        entryPrice: entry,
        ltp: liveLtp,
        peakPrice: storedPeak,
      });
      const peakPctRecovered = peakProfitPercent({
        entryPrice: entry,
        ltp: liveLtp,
        peakPrice: recoveredPeak,
      });
      const dropFromPeakStored =
        peakForStored > 0 ? ((peakForStored - storedLtp) / peakForStored) * 100 : 0;
      const dropFromPeakLive =
        peakForLive > 0 ? ((peakForLive - liveLtp) / peakForLive) * 100 : 0;
      const dropFromRecoveredPeak =
        recoveredPeak > 0
          ? ((recoveredPeak - liveLtp) / recoveredPeak) * 100
          : 0;

      rows.push({
        symbol: pos.symbol,
        exchange: pos.exchange,
        qty: pos.quantity,
        entry: round2(entry),
        entryTime: pos.entryTime ?? null,
        storedPeak: round2(storedPeak),
        peakStuckAtEntry: isPeakStuckAtEntry(pos),
        storedLtp: round2(storedLtp),
        liveYahooLtp: liveLtp ? round2(liveLtp) : null,
        yahooDayHigh: dayHigh ? round2(dayHigh) : null,
        histHighSinceEntry: histHigh != null ? round2(histHigh) : null,
        recoveredPeak: round2(recoveredPeak),
        pnlStoredPct: round2(pnlStored),
        pnlLivePct: round2(pnlLive),
        peakPctVsEntry: round2(peakPct),
        peakPctRecoveredVsEntry: round2(peakPctRecovered),
        trailPct,
        trailPctRecovered,
        stage1ArmPct: trailingArmThresholdPercent(settings),
        floorFromStoredPeak: round2(floorStored),
        floorFromLivePeak: round2(floorLive),
        floorFromRecoveredPeak: round2(floorRecovered),
        dropFromPeakStoredPct: round2(dropFromPeakStored),
        dropFromPeakLivePct: round2(dropFromPeakLive),
        dropFromRecoveredPeakPct: round2(dropFromRecoveredPeak),
        shouldExitOnStored: signalStored?.reason === "trailing_stop",
        shouldExitOnLive: signalLive?.reason === "trailing_stop",
        shouldExitOnRecoveredPeak:
          signalRecovered?.reason === "trailing_stop",
        exitMessageStored: signalStored?.message ?? null,
        exitMessageLive: signalLive?.message ?? null,
        exitMessageRecovered: signalRecovered?.message ?? null,
        autoTrailingStop: settings.autoTrailingStop !== false,
        focus: pos.symbol.toUpperCase() === focus,
      });
    }

    rows.sort((a, b) => {
      if (a.focus !== b.focus) return a.focus ? -1 : 1;
      return b.pnlLivePct - a.pnlLivePct;
    });

    const shouldHaveExited = rows.filter(
      (r) =>
        r.shouldExitOnStored ||
        r.shouldExitOnLive ||
        r.shouldExitOnRecoveredPeak
    );
    const winnersNotExiting = rows.filter(
      (r) =>
        r.pnlLivePct >= 5 &&
        r.dropFromRecoveredPeakPct >= (r.trailPctRecovered || r.trailPct || 2) &&
        !r.shouldExitOnRecoveredPeak
    );
    const stuckPeaks = rows.filter((r) => r.peakStuckAtEntry);

    users.push({
      userId,
      openCount: open.length,
      trailingOn: settings.autoTrailingStop !== false,
      stopLossPercent: settings.stopLossPercent,
      trailingStopPercent: settings.trailingStopPercent,
      trailingStopAfterTargetPercent: settings.trailingStopAfterTargetPercent,
      takeProfitPercent: settings.takeProfitPercent,
      focus,
      repairRequested: doRepair,
      repairedCount,
      repairPersisted,
      repairExits,
      focusRow: rows.find((r) => r.focus) ?? null,
      stuckPeakCount: stuckPeaks.length,
      stuckPeaks: stuckPeaks.map((r) => ({
        symbol: r.symbol,
        entry: r.entry,
        storedPeak: r.storedPeak,
        recoveredPeak: r.recoveredPeak,
        dropFromRecoveredPeakPct: r.dropFromRecoveredPeakPct,
        shouldExitOnRecoveredPeak: r.shouldExitOnRecoveredPeak,
      })),
      shouldHaveExitedNow: shouldHaveExited,
      suspiciousWinnersNotExiting: winnersNotExiting,
      allOpen: rows,
    });

    // Touch so Firestore shows audit ran (optional breadcrumb).
    if (doRepair) {
      void db
        .doc(`users/${userId}/data/paperTrading`)
        .set(
          { trailAuditRepairedAt: FieldValue.serverTimestamp() },
          { merge: true }
        )
        .catch(() => {});
    }
  }

  return NextResponse.json({
    ok: true,
    ranAt: new Date().toISOString(),
    note:
      "Trailing exit = LTP ≤ peak × (1 − trail%). If storedPeak ≈ entry while histHigh is higher, peakPrice was never persisted (sanitize bug). Use ?repair=1 to backfill peaks from Yahoo highs since entry.",
    users,
  });
}
