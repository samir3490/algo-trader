import type { NextRequest } from "next/server";
import type { DhanCredentials } from "@/lib/brokers/dhan/client";
import { loadServerDhanToken } from "@/lib/brokers/dhan/token-store";
import {
  getAdminAuth,
  getAdminFirestore,
  isFirebaseAdminConfigured,
} from "@/lib/firebase-admin";

export async function loadDhanQuoteCreds(
  userId: string
): Promise<DhanCredentials | null> {
  if (!userId || !isFirebaseAdminConfigured()) return null;
  try {
    const token = await loadServerDhanToken(getAdminFirestore(), userId);
    if (!token?.clientId || !token.accessToken) return null;
    return { clientId: token.clientId, accessToken: token.accessToken };
  } catch {
    return null;
  }
}

export async function loadDhanQuoteCredsFromRequest(
  request: NextRequest
): Promise<DhanCredentials | null> {
  if (!isFirebaseAdminConfigured()) return null;
  const authHeader = request.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";
  if (!idToken) return null;
  try {
    const decoded = await getAdminAuth().verifyIdToken(idToken);
    return loadDhanQuoteCreds(decoded.uid);
  } catch {
    return null;
  }
}
