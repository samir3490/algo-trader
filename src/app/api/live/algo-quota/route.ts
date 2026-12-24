import { NextRequest, NextResponse } from "next/server";
import {
  getAdminAuth,
  getAdminFirestore,
  isFirebaseAdminConfigured,
} from "@/lib/firebase-admin";
import { loadLiveBookForBroker } from "@/lib/live-trading/live-book";
import { resolveLiveCapitalLimit } from "@/lib/live-trading/capital-limits";
import { listStrategyUserIds, loadUserSettingsAdmin } from "@/lib/compliance/admin-data";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function requireUid(request: NextRequest): Promise<string | null> {
  const authHeader = request.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!idToken) return null;
  try {
    const decoded = await getAdminAuth().verifyIdToken(idToken);
    return decoded.uid;
  } catch {
    return null;
  }
}

/** Per-broker algo deployed capital. Personal holdings are excluded. */
export async function GET(request: NextRequest) {
  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json({ error: "Firebase admin not configured" }, { status: 503 });
  }
  const cronSecret = process.env.CRON_SECRET?.trim() || "";
  const auth = request.headers.get("authorization")?.trim() || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const uid =
    cronSecret && bearer === cronSecret
      ? (await listStrategyUserIds(getAdminFirestore()))[0] || null
      : await requireUid(request);
  if (!uid) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const db = getAdminFirestore();
  const settings = await loadUserSettingsAdmin(db, uid);
  const capitalLimit = resolveLiveCapitalLimit({
    liveCapitalLimit: settings.liveCapitalLimit,
  });

  const brokers = {} as Record<
    string,
    { ok: boolean; deployed: number; openCount: number; remaining: number; message?: string }
  >;
  for (const broker of ["zerodha", "dhan"] as const) {
    const book = await loadLiveBookForBroker(db, uid, broker);
    const deployed = book.ok ? book.deployed : 0;
    brokers[broker] = {
      ok: book.ok,
      deployed,
      openCount: book.ok ? book.openCount : 0,
      remaining: Math.max(0, capitalLimit - deployed),
      ...(book.ok ? {} : { message: book.message }),
    };
  }

  return NextResponse.json({ capitalLimit, brokers });
}
