import { NextResponse } from "next/server";
import {
  ensureNseEquityUniverse,
  getNseEqInstruments,
} from "@/lib/universe/nse-equity-list";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureNseEquityUniverse();
  const rows = getNseEqInstruments();
  return NextResponse.json({
    count: rows.length,
    symbols: rows.map((row) => row.symbol),
  });
}
