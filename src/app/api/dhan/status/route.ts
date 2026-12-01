import { NextRequest, NextResponse } from "next/server";
import {
  getAdminAuth,
  getAdminFirestore,
  isFirebaseAdminConfigured,
} from "@/lib/firebase-admin";
import { loadServerDhanToken } from "@/lib/brokers/dhan/token-store";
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

/** Check whether a Dhan token is stored and still accepted by the API. */
export async function GET(request: NextRequest) {
  try {
    if (!isFirebaseAdminConfigured()) {
      return NextResponse.json(
        { connected: false, error: "Firebase admin not configured" },
        { status: 500 }
      );
    }
    const userId = await requireUid(request);
    if (!userId) {
      return NextResponse.json(
        { connected: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const db = getAdminFirestore();
    const token = await loadServerDhanToken(db, userId);
    if (!token) {
      return NextResponse.json({
        connected: false,
        broker: "dhan",
        message:
          "No Dhan token saved — paste Client ID + access token in Settings",
      });
    }

    const profile = await dhanGetProfile(token);
    return NextResponse.json({
      connected: profile.ok,
      broker: "dhan",
      clientId: token.clientId,
      updatedAt: token.updatedAt,
      message: profile.ok
        ? "Dhan connected"
        : profile.message ||
          "Dhan token rejected — generate a fresh access token",
    });
  } catch (e) {
    return NextResponse.json(
      {
        connected: false,
        broker: "dhan",
        error: e instanceof Error ? e.message : "Dhan status failed",
      },
      { status: 500 }
    );
  }
}
