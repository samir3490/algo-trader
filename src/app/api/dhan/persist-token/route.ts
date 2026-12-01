import { NextRequest, NextResponse } from "next/server";
import {
  getAdminAuth,
  getAdminFirestore,
  isFirebaseAdminConfigured,
} from "@/lib/firebase-admin";
import {
  clearServerDhanToken,
  saveServerDhanToken,
} from "@/lib/brokers/dhan/token-store";
import { dhanGetProfile } from "@/lib/brokers/dhan/client";

export const dynamic = "force-dynamic";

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

/** Save or clear encrypted Dhan access token for server/cron live trading. */
export async function POST(request: NextRequest) {
  try {
    if (!isFirebaseAdminConfigured()) {
      return NextResponse.json(
        { error: "Firebase admin not configured" },
        { status: 500 }
      );
    }
    const userId = await requireUid(request);
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      clientId?: string;
      accessToken?: string;
      clear?: boolean;
    };

    const db = getAdminFirestore();

    if (body.clear) {
      await clearServerDhanToken(db, userId);
      return NextResponse.json({ ok: true, cleared: true, broker: "dhan" });
    }

    const clientId = String(body.clientId || "").trim();
    const accessToken = String(body.accessToken || "").trim();
    if (!clientId || !accessToken) {
      return NextResponse.json(
        { error: "clientId and accessToken are required" },
        { status: 400 }
      );
    }

    const probe = await dhanGetProfile({ clientId, accessToken });
    if (!probe.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: probe.message || "Dhan rejected this token",
        },
        { status: 400 }
      );
    }

    await saveServerDhanToken(db, userId, { clientId, accessToken });
    return NextResponse.json({
      ok: true,
      broker: "dhan",
      clientId,
      message: "Dhan token saved for server/cron trading",
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to save Dhan token" },
      { status: 500 }
    );
  }
}
