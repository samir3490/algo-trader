import type { ActiveStrategy } from "@/lib/firebase";
import {
  getDefaultParams,
  STRATEGY_DEFINITIONS,
} from "@/lib/strategies/definitions";
import {
  BANK_NIFTY_SYMBOLS,
  NIFTY50_SYMBOLS,
  TOP100_SYMBOLS,
  type UniversePreset,
} from "@/lib/universe/symbol-lists";
import { getNseEqSymbols } from "@/lib/universe/nse-equity-list";

export interface BuildUniverseStrategiesOptions {
  mode?: "paper" | "live";
  timeframe?: string;
  universe?: UniversePreset;
  /** Only include these strategy definition ids; default = all 12. */
  strategyIds?: string[];
}

function symbolsForUniverse(universe: UniversePreset): string[] {
  if (universe === "banknifty") return [...BANK_NIFTY_SYMBOLS];
  if (universe === "top100") return [...TOP100_SYMBOLS];
  if (universe === "nse") return getNseEqSymbols();
  return [...NIFTY50_SYMBOLS];
}

function sameSymbolSet(symbols: string[], expected: string[]): boolean {
  if (symbols.length !== expected.length) return false;
  const set = new Set(symbols);
  return expected.every((symbol) => set.has(symbol));
}

/** True when a scanner is still limited to Nifty 50 or Top 100. */
export function isNarrowUniverseScanner(strategy: {
  universe?: string;
  symbols?: string[];
}): boolean {
  if (strategy.universe === "nse" || strategy.universe === "banknifty") {
    return false;
  }
  if (strategy.universe === "nifty50" || strategy.universe === "top100") {
    return true;
  }
  const symbols = (strategy.symbols ?? [])
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  return (
    sameSymbolSet(symbols, NIFTY50_SYMBOLS) ||
    sameSymbolSet(symbols, TOP100_SYMBOLS)
  );
}

/** Widen a Nifty 50 or Top 100 scanner to the NSE mainboard EQ list. */
export function widenScannerToNseEq<T extends {
  universe?: string;
  symbols?: string[];
  symbol: string;
}>(strategy: T): T {
  if (!isNarrowUniverseScanner(strategy)) return strategy;
  const symbols = getNseEqSymbols();
  return {
    ...strategy,
    universe: "nse",
    symbols: [],
    symbol: symbols[0] ?? strategy.symbol,
  };
}

/** One running instance per strategy type — scans full list (no per-symbol rows). */
export function buildNifty50UniverseStrategies(
  options?: BuildUniverseStrategiesOptions
): ActiveStrategy[] {
  const universe = options?.universe ?? "nse";
  const symbols = symbolsForUniverse(universe);

  const defs = options?.strategyIds?.length
    ? STRATEGY_DEFINITIONS.filter((d) => options.strategyIds!.includes(d.id))
    : STRATEGY_DEFINITIONS;

  const now = new Date().toISOString();
  const stamp = Date.now();

  return defs.map((def, i) => ({
    id: `universe-${def.id}-${stamp}-${i}`,
    name: def.name,
    symbol: symbols[0] ?? "RELIANCE",
    symbols: universe === "nse" ? [] : [...symbols],
    universe,
    exchange: "NSE",
    timeframe: options?.timeframe ?? "Day",
    mode: options?.mode ?? "paper",
    status: "running" as const,
    params: getDefaultParams(def),
    createdAt: now,
    signals: 0,
    pnl: 0,
  }));
}
