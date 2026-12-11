import { NextRequest, NextResponse } from "next/server";
import { getAdminFirestore, isFirebaseAdminConfigured } from "@/lib/firebase-admin";
import {
  listStrategyUserIds,
  loadPaperStateAdmin,
  loadUserSettingsAdmin,
} from "@/lib/compliance/admin-data";
import { resolveAutomationSettings } from "@/lib/settings/automation-settings";
import { ensurePositions, getOpenPositions } from "@/lib/portfolio/position-manager";
import {
  evaluatePositionRiskExit,
  peakProfitPercent,
  resolveTrailingStopPercent,
  trailingArmThresholdPercent,
} from "@/lib/risk/paper-risk-guard";
import { fetchYahooQuote } from "@/lib/market-data/yahoo";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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
  const db = getAdminFirestore();
  const userIds = await listStrategyUserIds(db);
  const users = [];

  for (const userId of userIds) {
    const [settingsRaw, paperRaw] = await Promise.all([
      loadUserSettingsAdmin(db, userId),
      loadPaperStateAdmin(db, userId),
    ]);
    const settings = resolveAutomationSettings(settingsRaw, "paper");
    const paper = ensurePositions(paperRaw);
    const open = getOpenPositions(paper);

    const rows = [];
    for (const pos of open) {
      const entry = pos.entryPrice;
      const storedPeak = pos.peakPrice ?? entry;
      const storedLtp = pos.ltp;
      const yahoo = await fetchYahooQuote(pos.symbol, pos.exchange || "NSE");
      const liveLtp = yahoo?.lastPrice ?? storedLtp;
      const peakForStored = Math.max(storedPeak, storedLtp);
      const peakForLive = Math.max(storedPeak, liveLtp);
      const trailPct = resolveTrailingStopPercent(
        { entryPrice: entry, ltp: storedLtp, peakPrice: storedPeak },
        settings
      );
      const floorStored = peakForStored * (1 - trailPct / 100);
      const floorLive = peakForLive * (1 - trailPct / 100);
      const signalStored = evaluatePositionRiskExit(pos, settingsRaw);
      const signalLive = evaluatePositionRiskExit(
        { ...pos, ltp: liveLtp, peakPrice: Math.max(storedPeak, liveLtp) },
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
      const dropFromPeakStored =
        peakForStored > 0 ? ((peakForStored - storedLtp) / peakForStored) * 100 : 0;
      const dropFromPeakLive =
        peakForLive > 0 ? ((peakForLive - liveLtp) / peakForLive) * 100 : 0;

      rows.push({
        symbol: pos.symbol,
        exchange: pos.exchange,
        qty: pos.quantity,
        entry: round2(entry),
        storedPeak: round2(storedPeak),
        storedLtp: round2(storedLtp),
        liveYahooLtp: liveLtp ? round2(liveLtp) : null,
        pnlStoredPct: round2(pnlStored),
        pnlLivePct: round2(pnlLive),
        peakPctVsEntry: round2(peakPct),
        trailPct,
        stage1ArmPct: trailingArmThresholdPercent(settings),
        floorFromStoredPeak: round2(floorStored),
        floorFromLivePeak: round2(floorLive),
        dropFromPeakStoredPct: round2(dropFromPeakStored),
        dropFromPeakLivePct: round2(dropFromPeakLive),
        shouldExitOnStored: signalStored?.reason === "trailing_stop",
        shouldExitOnLive: signalLive?.reason === "trailing_stop",
        exitMessageStored: signalStored?.message ?? null,
        exitMessageLive: signalLive?.message ?? null,
        autoTrailingStop: settings.autoTrailingStop !== false,
        focus: pos.symbol.toUpperCase() === focus,
      });
    }

    rows.sort((a, b) => {
      if (a.focus !== b.focus) return a.focus ? -1 : 1;
      return b.pnlLivePct - a.pnlLivePct;
    });

    const shouldHaveExited = rows.filter(
      (r) => r.shouldExitOnStored || r.shouldExitOnLive
    );
    const winnersNotExiting = rows.filter(
      (r) =>
        r.pnlLivePct >= 5 &&
        r.dropFromPeakLivePct >= (r.trailPct || 2) &&
        !r.shouldExitOnLive
    );

    users.push({
      userId,
      openCount: open.length,
      trailingOn: settings.autoTrailingStop !== false,
      stopLossPercent: settings.stopLossPercent,
      trailingStopPercent: settings.trailingStopPercent,
      trailingStopAfterTargetPercent: settings.trailingStopAfterTargetPercent,
      takeProfitPercent: settings.takeProfitPercent,
      focus,
      focusRow: rows.find((r) => r.focus) ?? null,
      shouldHaveExitedNow: shouldHaveExited,
      suspiciousWinnersNotExiting: winnersNotExiting,
      allOpen: rows,
    });
  }

  return NextResponse.json({
    ok: true,
    ranAt: new Date().toISOString(),
    note: "Compares stored peak/LTP vs Yahoo. Trailing exit = LTP ≤ peak × (1 − trail%). If stored peak is far below the high you saw on screen, the trail never armed at that high.",
    users,
  });
}
