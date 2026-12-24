import type { OHLC } from "@/types";

export interface SupertrendPoint {
  atr: number;
  upper: number;
  lower: number;
  /** 1 = uptrend, -1 = downtrend. 0 until the series is warm. */
  direction: 1 | -1 | 0;
  value: number;
}

function trueRange(bar: OHLC, prevClose: number): number {
  return Math.max(
    bar.high - bar.low,
    Math.abs(bar.high - prevClose),
    Math.abs(bar.low - prevClose)
  );
}

/** Wilder ATR aligned to bars. NaN until `period` true ranges exist. */
export function computeWilderAtrSeries(bars: OHLC[], period: number): number[] {
  const out = new Array<number>(bars.length).fill(NaN);
  if (period < 1 || bars.length < period) return out;

  const tr: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    const prevClose = i > 0 ? bars[i - 1]!.close : bars[i]!.close;
    tr[i] = trueRange(bars[i]!, prevClose);
  }

  let atr = 0;
  for (let i = 0; i < period; i++) atr += tr[i]!;
  atr /= period;
  out[period - 1] = atr;

  for (let i = period; i < bars.length; i++) {
    atr = (atr * (period - 1) + tr[i]!) / period;
    out[i] = atr;
  }
  return out;
}

/**
 * Standard Supertrend: trailing ATR bands that flip when close crosses the active band.
 * Series is aligned to `bars`. Points stay at direction 0 until ATR is warm.
 */
export function computeSupertrendSeries(
  bars: OHLC[],
  period = 10,
  multiplier = 3
): SupertrendPoint[] {
  const atr = computeWilderAtrSeries(bars, period);
  const out: SupertrendPoint[] = bars.map(() => ({
    atr: NaN,
    upper: NaN,
    lower: NaN,
    direction: 0,
    value: NaN,
  }));

  let prevUpper = NaN;
  let prevLower = NaN;
  let prevDirection: 1 | -1 | 0 = 0;

  for (let i = 0; i < bars.length; i++) {
    const atrValue = atr[i]!;
    if (!Number.isFinite(atrValue)) continue;

    const bar = bars[i]!;
    const hl2 = (bar.high + bar.low) / 2;
    const basicUpper = hl2 + multiplier * atrValue;
    const basicLower = hl2 - multiplier * atrValue;

    let upper = basicUpper;
    let lower = basicLower;
    if (Number.isFinite(prevUpper) && Number.isFinite(prevLower)) {
      const prevClose = bars[i - 1]!.close;
      upper =
        basicUpper < prevUpper || prevClose > prevUpper ? basicUpper : prevUpper;
      lower =
        basicLower > prevLower || prevClose < prevLower ? basicLower : prevLower;
    }

    let direction: 1 | -1 = prevDirection === 0 ? (bar.close >= hl2 ? 1 : -1) : prevDirection;
    if (prevDirection === -1 && bar.close > upper) direction = 1;
    else if (prevDirection === 1 && bar.close < lower) direction = -1;

    out[i] = {
      atr: atrValue,
      upper,
      lower,
      direction,
      value: direction === 1 ? lower : upper,
    };
    prevUpper = upper;
    prevLower = lower;
    prevDirection = direction;
  }

  return out;
}
