import { NextRequest, NextResponse } from "next/server";
import {
  getAdminAuth,
  getAdminFirestore,
  isFirebaseAdminConfigured,
} from "@/lib/firebase-admin";
import { loadPrivateMarketsSnapshot } from "@/lib/private-markets/store";
import {
  clearPaperBook,
  loadPaperBook,
  removePaperPosition,
  upsertPaperPosition,
} from "@/lib/private-markets/paper-store";
import {
  buildPaperPosition,
  planPaperBuy,
} from "@/lib/private-markets/paper-buy";
import { markPaperPositions } from "@/lib/private-markets/paper-mark";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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

/** List paper research positions with live / snapshot marks. */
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
  const [book, snap] = await Promise.all([
    loadPaperBook(db, uid),
    loadPrivateMarketsSnapshot(db),
  ]);
  const marked = await markPaperPositions(
    book.positions,
    snap?.items || [],
    { refreshUnlistedLtp: true }
  );

  return NextResponse.json({
    researchOnly: true,
    updatedAt: book.updatedAt,
    positions: marked,
  });
}

/**
 * Dummy paper buy — tracks min IPO lot or 1 unlisted share.
 * Body: { opportunityId: string }
 * Does NOT place a real broker order.
 */
export async function POST(request: NextRequest) {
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

  let body: { opportunityId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const opportunityId = (body.opportunityId || "").trim();
  if (!opportunityId) {
    return NextResponse.json(
      { error: "opportunityId required" },
      { status: 400 }
    );
  }

  const db = getAdminFirestore();
  const snap = await loadPrivateMarketsSnapshot(db);
  const item = snap?.items.find((i) => i.id === opportunityId);
  if (!item) {
    return NextResponse.json(
      { error: "Opportunity not found in research cache — refresh first" },
      { status: 404 }
    );
  }

  const plan = await planPaperBuy(item);
  if ("error" in plan) {
    return NextResponse.json({ error: plan.error }, { status: 400 });
  }

  const position = buildPaperPosition(item, plan);
  const book = await upsertPaperPosition(db, uid, position);
  const marked = await markPaperPositions([position], snap?.items || [], {
    refreshUnlistedLtp: item.kind === "unlisted",
  });

  return NextResponse.json({
    researchOnly: true,
    message: "Paper buy recorded (not a real order)",
    position: marked[0],
    count: book.positions.length,
  });
}

/**
 * Remove one paper lot or clear all.
 * Body: { opportunityId: string } | { clearAll: true }
 */
export async function DELETE(request: NextRequest) {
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

  let body: { opportunityId?: string; clearAll?: boolean } = {};
  try {
    body = await request.json();
  } catch {
    /* empty body ok for query param */
  }
  const opportunityId =
    (body.opportunityId || "").trim() ||
    request.nextUrl.searchParams.get("opportunityId") ||
    "";
  const clearAll =
    body.clearAll === true ||
    request.nextUrl.searchParams.get("clearAll") === "1";

  const db = getAdminFirestore();
  if (clearAll) {
    const book = await clearPaperBook(db, uid);
    return NextResponse.json({
      researchOnly: true,
      message: "All paper lots cleared",
      count: book.positions.length,
    });
  }
  if (!opportunityId) {
    return NextResponse.json(
      { error: "opportunityId or clearAll required" },
      { status: 400 }
    );
  }
  const book = await removePaperPosition(db, uid, opportunityId);
  return NextResponse.json({
    researchOnly: true,
    message: "Paper lot removed",
    count: book.positions.length,
  });
}
