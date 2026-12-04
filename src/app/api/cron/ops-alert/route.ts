import { NextRequest, NextResponse } from "next/server";
import { sendHealthAlertEmail } from "@/lib/email";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

function authorizeCron(request: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return { ok: false as const, status: 503, error: "CRON_SECRET missing" };
  }
  const auth = request.headers.get("authorization")?.trim() ?? "";
  const token = auth.startsWith("Bearer ")
    ? auth.slice("Bearer ".length).trim()
    : auth;
  if (!token || token !== secret) {
    return { ok: false as const, status: 401, error: "Unauthorized" };
  }
  return { ok: true as const };
}

function emailConfigured() {
  const user = Boolean(process.env.EMAIL_USER?.trim());
  const pass = Boolean(process.env.EMAIL_APP_PASSWORD?.trim());
  const to = Boolean(
    process.env.EMAIL_RECIPIENT?.trim() || process.env.EMAIL_USER?.trim()
  );
  return {
    ok: user && pass && to,
    EMAIL_USER: user,
    EMAIL_APP_PASSWORD: pass,
    EMAIL_RECIPIENT: to,
    sentTo: process.env.EMAIL_RECIPIENT || process.env.EMAIL_USER || null,
  };
}

/**
 * Contabo / ops alerts → your EMAIL_RECIPIENT via existing Gmail config on Vercel.
 * POST JSON: { title, message, kind?: "ops_alert"|"ops_recovered"|"cron_failed" }
 * GET ?title=&message= for quick manual tests.
 */
export async function POST(request: NextRequest) {
  const auth = authorizeCron(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const configured = emailConfigured();
  if (!configured.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: "Email not configured on Vercel (EMAIL_USER / EMAIL_APP_PASSWORD / EMAIL_RECIPIENT)",
        configured,
      },
      { status: 503 }
    );
  }

  let body: { title?: string; message?: string; kind?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }

  const title = (body.title || "Algo VPS alert").slice(0, 200);
  const message = (body.message || "No details provided").slice(0, 4000);
  const kindRaw = body.kind || "ops_alert";
  const kind =
    kindRaw === "ops_recovered" || kindRaw === "cron_failed"
      ? kindRaw
      : "ops_alert";

  await sendHealthAlertEmail({ kind, title, message });

  return NextResponse.json({
    ok: true,
    sentTo: configured.sentTo,
    title,
    kind,
  });
}

export async function GET(request: NextRequest) {
  const auth = authorizeCron(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const configured = emailConfigured();
  if (!configured.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: "Email not configured on Vercel",
        configured,
      },
      { status: 503 }
    );
  }

  const title =
    request.nextUrl.searchParams.get("title") || "Algo ops alert test";
  const message =
    request.nextUrl.searchParams.get("message") ||
    "If you received this, Contabo → Vercel email alerts work.";

  await sendHealthAlertEmail({
    kind: "ops_alert",
    title,
    message,
  });

  return NextResponse.json({
    ok: true,
    sentTo: configured.sentTo,
    title,
  });
}
