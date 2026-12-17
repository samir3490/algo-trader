import { FieldValue, type Firestore } from "firebase-admin/firestore";
import type { UserAuditEntry, UserAuditSeverity } from "./user-audit-log";
import { sanitizeAuditEntries } from "./sanitize-audit";

/** Keep the audit doc well under Firestore's 1 MiB limit. */
const MAX_ENTRIES = 80;
const MAX_META_CHARS = 2500;

function trimMeta(
  meta: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  // Drop bulky nested diagnostics detail arrays — keep counts / skipReasons only.
  const slim: Record<string, unknown> = { ...meta };
  const diag = slim.diagnostics;
  if (diag && typeof diag === "object") {
    const d = diag as Record<string, unknown>;
    slim.diagnostics = {
      buySignals: d.buySignals,
      sellSignals: d.sellSignals,
      buyDecisions: d.buyDecisions,
      sellDecisions: d.sellDecisions,
      skippedDecisions: d.skippedDecisions,
      gateBlocked: d.gateBlocked,
      riskBlocked: d.riskBlocked,
      liveSignals: d.liveSignals,
      paperSignals: d.paperSignals,
      skipReasons: d.skipReasons,
    };
  }
  // Never persist per-symbol detail dumps in the shared audit doc.
  delete (slim as { details?: unknown }).details;
  delete (slim as { scanDetails?: unknown }).scanDetails;
  if (slim.diagnostics && typeof slim.diagnostics === "object") {
    const d = slim.diagnostics as Record<string, unknown>;
    delete d.details;
    delete d.buyDetails;
    delete d.sellDetails;
    delete d.paperSkip;
    delete d.liveSkip;
  }

  let json = "";
  try {
    json = JSON.stringify(slim);
  } catch {
    return { note: "meta_unserializable" };
  }
  if (json.length <= MAX_META_CHARS) return slim;
  return {
    truncated: true,
    preview: json.slice(0, MAX_META_CHARS),
  };
}

function estimateEntriesBytes(entries: unknown[]): number {
  try {
    return Buffer.byteLength(JSON.stringify(entries), "utf8");
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
}

export async function appendUserAuditLogAdmin(
  db: Firestore,
  userId: string,
  entry: {
    severity: UserAuditSeverity;
    source: string;
    message: string;
    meta?: Record<string, unknown>;
    timestamp?: string;
  }
): Promise<void> {
  const ref = db.doc(`users/${userId}/data/auditLog`);
  try {
    const snap = await ref.get();
    const existing = (snap.data()?.entries ?? []) as UserAuditEntry[];
    const row: UserAuditEntry = {
      id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: entry.timestamp ?? new Date().toISOString(),
      severity: entry.severity,
      source: entry.source,
      message: String(entry.message || "").slice(0, 500),
      ...(trimMeta(entry.meta) != null
        ? { meta: trimMeta(entry.meta) }
        : {}),
    };

    let next = sanitizeAuditEntries([row, ...existing]).slice(0, MAX_ENTRIES);
    // If still huge (legacy fat metas), keep dropping until under ~700KB.
    while (next.length > 10 && estimateEntriesBytes(next) > 700_000) {
      next = next.slice(0, Math.max(10, Math.floor(next.length * 0.6)));
    }

    // Full replace — do not merge with a bloated prior document.
    await ref.set({
      entries: next,
      updatedAt: FieldValue.serverTimestamp(),
    });
  } catch (e) {
    // Never let audit logging abort strategy scans / trades.
    console.error(`appendUserAuditLogAdmin failed for ${userId}:`, e);
    try {
      await ref.set({
        entries: sanitizeAuditEntries([
          {
            id: `audit-reset-${Date.now()}`,
            timestamp: new Date().toISOString(),
            severity: "WARN",
            source: "AuditLog",
            message:
              "Audit log was reset after exceeding Firestore size limit",
          },
        ]),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } catch (e2) {
      console.error(`audit log emergency reset failed for ${userId}:`, e2);
    }
  }
}
