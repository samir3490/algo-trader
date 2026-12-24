import type { OHLC } from "@/types";

export interface StochasticPoint {
  k: number;
  d: number;
}

function rawK(bars: OHLC[], index: number, kPeriod: number): number {
  const start = index - kPeriod + 1;
  let low = Infinity;
  let high = -Infinity;
  for (let i = start; i <= index; i++) {
    low = Math.min(low, bars[i]!.low);
    high = Math.max(high, bars[i]!.high);
  }
  if (!(high > low)) return 50;
  return ((bars[index]!.close - low) / (high - low)) * 100;
}

/** %K and %D (%D is the SMA of %K). NaN until both are warm. */
export function computeStochasticSeries(
  bars: OHLC[],
  kPeriod = 14,
  dPeriod = 3
): StochasticPoint[] {
  const out: StochasticPoint[] = bars.map(() => ({ k: NaN, d: NaN }));
  if (kPeriod < 1 || dPeriod < 1) return out;

  const kValues = new Array<number>(bars.length).fill(NaN);
  for (let i = kPeriod - 1; i < bars.length; i++) {
    kValues[i] = rawK(bars, i, kPeriod);
    out[i]!.k = kValues[i]!;
  }

  const firstD = kPeriod - 1 + dPeriod - 1;
  for (let i = firstD; i < bars.length; i++) {
    let sum = 0;
    let count = 0;
    for (let j = i - dPeriod + 1; j <= i; j++) {
      const k = kValues[j]!;
      if (!Number.isFinite(k)) {
        count = 0;
        break;
      }
      sum += k;
      count += 1;
    }
    if (count === dPeriod) out[i]!.d = sum / dPeriod;
  }
  return out;
}
