import { NextRequest, NextResponse } from "next/server";
import {
  ensureNseEquityUniverse,
  getNseEqInstruments,
} from "@/lib/universe/nse-equity-list";

const MAX_RESULTS = 20;

export async function GET(request: NextRequest) {
  const search = request.nextUrl.searchParams.get("search")?.trim().toUpperCase() || "";
  const exchange = request.nextUrl.searchParams.get("exchange")?.toUpperCase() as "NSE" | "BSE" | null;

  if (exchange === "BSE") {
    return NextResponse.json([]);
  }

  await ensureNseEquityUniverse();
  const instruments = getNseEqInstruments();

  if (!search) {
    return NextResponse.json(
      instruments.slice(0, MAX_RESULTS).map((inst) => ({
        tradingsymbol: inst.symbol,
        name: inst.name,
        exchange: "NSE",
        instrument_type: "EQ",
      }))
    );
  }

  const exactSymbol: typeof instruments = [];
  const startsWithSymbol: typeof instruments = [];
  const containsInName: typeof instruments = [];

  for (const inst of instruments) {
    const sym = inst.symbol.toUpperCase();
    const name = inst.name.toUpperCase();

    if (sym === search) {
      exactSymbol.push(inst);
    } else if (sym.startsWith(search)) {
      startsWithSymbol.push(inst);
    } else if (name.includes(search) || sym.includes(search)) {
      containsInName.push(inst);
    }
  }

  const results = [...exactSymbol, ...startsWithSymbol, ...containsInName].slice(0, MAX_RESULTS);
  return NextResponse.json(
    results.map((inst) => ({
      tradingsymbol: inst.symbol,
      name: inst.name,
      exchange: "NSE",
      instrument_type: "EQ",
    }))
  );
}
