import { NextResponse } from "next/server";
import { isMarketOpen } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** Public schedule info — no auth required. */
export async function GET() {
  return NextResponse.json({
    autoTrading: true,
    schedule: "Every 30 minutes, Monday–Friday, 9:15 AM–3:30 PM IST",
    scheduler: "Contabo VPS → /api/cron/strategies",
    marketOpen: isMarketOpen(),
    requirements: [
      "Strategies must be Running on the Strategies page",
      "Paper mode for automatic BUY orders (~₹1L each, max 10 positions)",
      "Exits via stop-loss / take-profit in Settings",
    ],
  });
}
