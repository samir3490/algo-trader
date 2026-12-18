import { NextRequest, NextResponse } from "next/server";
import {
  getAdminAuth,
  getAdminFirestore,
  isFirebaseAdminConfigured,
} from "@/lib/firebase-admin";
import { loadPrivateMarketsSnapshot } from "@/lib/private-markets/store";
import { refreshPublicPrivateMarkets } from "@/lib/private-markets/refresh";
import { toScoredPrivateMarketItem } from "@/lib/private-markets/scorecard";
import { loadPaperBook } from "@/lib/private-markets/paper-store";
import { markPaperPositions } from "@/lib/private-markets/paper-mark";
import type { MarkedPaperPosition } from "@/lib/private-markets/paper-types";
import type {
  DataConfidence,
  PrivateMarketKind,
  Recommendation,
  RiskLevel,
  StrengthLabel,
} from "@/lib/private-markets/types";
import { PRIVATE_MARKET_KINDS } from "@/lib/private-markets/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type SortKey =
  | "score"
  | "name"
  | "gmp"
  | "subscription"
  | "risk"
  | "minInvestment"
  | "closeDate";

async function requireUid(request: NextRequest): Promise<string | null> {
  const authHeader = request.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7)
    : "";
  if (!idToken) return null;
  try {
    const decoded = await getAdminAuth().verifyIdToken(idToken);
    return decoded.uid;
  } catch {
    return null;
  }
}

const RISK_ORDER: Record<RiskLevel, number> = {
  Low: 0,
  Medium: 1,
  High: 2,
  Critical: 3,
};

/** Scored IPO / unlisted / LVX research rows from daily cache. */
export async function GET(request: NextRequest) {
  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json(
      { error: "Firebase admin not configured" },
      { status: 500 }
    );
  }
  const uid = await requireUid(request);
  if (!uid) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getAdminFirestore();
  let snap = await loadPrivateMarketsSnapshot(db);
  if (!snap || snap.items.length === 0) {
    try {
      snap = await refreshPublicPrivateMarkets(db);
    } catch (e) {
      return NextResponse.json(
        {
          error: e instanceof Error ? e.message : "No snapshot yet",
          items: [],
        },
        { status: 503 }
      );
    }
  }

  const sp = request.nextUrl.searchParams;
  const kind = sp.get("kind") as PrivateMarketKind | "all" | null;
  const q = (sp.get("q") || "").trim().toLowerCase();
  const strength = sp.get("strength") as StrengthLabel | null;
  const segment = (sp.get("segment") || "").trim().toLowerCase();
  const status = (sp.get("status") || "").trim().toLowerCase();
  const risk = sp.get("risk") as RiskLevel | null;
  const recommendation = sp.get("recommendation") as Recommendation | null;
  const confidence = sp.get("confidence") as DataConfidence | null;
  const minScoreRaw = sp.get("minScore");
  const minScore =
    minScoreRaw != null && minScoreRaw !== ""
      ? Number(minScoreRaw)
      : undefined;
  const sort = (sp.get("sort") as SortKey) || "score";
  const redFlagsOnly = sp.get("redFlags") === "1";

  const book = await loadPaperBook(db, uid);
  const markedPaper = await markPaperPositions(
    book.positions,
    snap.items,
    {
      // Live scrape only held unlisted names (usually few)
      refreshUnlistedLtp: true,
    }
  );
  const paperByOpp = new Map(
    markedPaper.map((p) => [p.opportunityId, p] as const)
  );

  const kindSet = new Set<string>(PRIVATE_MARKET_KINDS);
  let items = snap.items
    .filter((item) => kindSet.has(item.kind))
    .map((item) => {
      const scored = toScoredPrivateMarketItem(item);
      const paper: MarkedPaperPosition | undefined = paperByOpp.get(item.id);
      return paper ? { ...scored, paper } : scored;
    });

  if (kind && kind !== "all") {
    items = items.filter((i) => i.kind === kind);
  }
  if (q) {
    items = items.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        (i.symbol || "").toLowerCase().includes(q) ||
        (i.sector || "").toLowerCase().includes(q)
    );
  }
  if (strength) {
    items = items.filter((i) => i.strength.label === strength);
  }
  if (segment) {
    items = items.filter((i) =>
      (i.segment || "").toLowerCase().includes(segment)
    );
  }
  if (status) {
    items = items.filter((i) => (i.status || "").toLowerCase() === status);
  }
  if (risk) {
    items = items.filter((i) => i.riskLevel === risk);
  }
  if (recommendation) {
    items = items.filter((i) => i.recommendation === recommendation);
  }
  if (confidence) {
    items = items.filter((i) => i.dataConfidence === confidence);
  }
  if (minScore != null && Number.isFinite(minScore)) {
    items = items.filter((i) => i.strength.score >= minScore);
  }
  if (redFlagsOnly) {
    items = items.filter((i) => i.redFlags.length > 0);
  }

  items.sort((a, b) => {
    switch (sort) {
      case "name":
        return a.name.localeCompare(b.name);
      case "gmp":
        return (b.gmpPct ?? b.gmp ?? -9999) - (a.gmpPct ?? a.gmp ?? -9999);
      case "subscription":
        return (b.subscriptionTimes ?? -1) - (a.subscriptionTimes ?? -1);
      case "risk":
        return RISK_ORDER[b.riskLevel] - RISK_ORDER[a.riskLevel];
      case "minInvestment":
        return (
          (a.minInvestmentEstimate ?? Number.POSITIVE_INFINITY) -
          (b.minInvestmentEstimate ?? Number.POSITIVE_INFINITY)
        );
      case "closeDate":
        return (a.closeDate || "9999").localeCompare(b.closeDate || "9999");
      case "score":
      default:
        return b.strength.score - a.strength.score;
    }
  });

  return NextResponse.json({
    fetchedAt: snap.fetchedAt,
    sources: snap.sources,
    errors: snap.errors || [],
    count: items.length,
    researchOnly: true,
    paperPositions: markedPaper,
    items,
  });
}
