import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import { isNseEquityHoliday } from "@/lib/market-data/nse-holidays";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatNumber(num: number): string {
  return new Intl.NumberFormat("en-IN").format(num);
}

const IST = "Asia/Kolkata";

export const IST_DATETIME_FORMAT: Intl.DateTimeFormatOptions = {
  timeZone: IST,
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
};

/** Shorter IST display for table columns — no seconds. */
export const IST_DATETIME_COMPACT_FORMAT: Intl.DateTimeFormatOptions = {
  timeZone: IST,
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
};

const IST_DATE_COMPACT_FORMAT: Intl.DateTimeFormatOptions = {
  timeZone: IST,
  day: "numeric",
  month: "short",
};

/** Table header/cell classes — `w-0` shrinks column to content width. */
export const tableDateTimeThClass =
  "text-left py-2 pl-3 pr-1 font-medium w-0 whitespace-nowrap";
export const tableDateTimeTdClass =
  "py-2 pl-3 pr-1 text-[10px] leading-tight text-text-tertiary font-mono whitespace-nowrap w-0";

/** Current date+time in IST for storage and display. */
export function nowISTDateTimeString(now = new Date()): string {
  return now.toLocaleString("en-IN", IST_DATETIME_FORMAT);
}

/**
 * Indian market timestamps are often stored without a zone. Treat naive
 * `YYYY-MM-DD HH:mm[:ss]` / `YYYY-MM-DDTHH:mm[:ss]` as IST (+05:30).
 * Leave values that already have Z or an offset untouched.
 */
export function assumeIstIfNaive(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return s;
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) return s;
  const iso = s.match(
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?(?:\.\d+)?$/
  );
  if (iso) {
    const sec = iso[3] ?? "00";
    return `${iso[1]}T${iso[2]}:${sec}+05:30`;
  }
  // "16 Dec 2026, 14:30:00" / "16 Dec 2026 14:30:00" (en-IN IST wall clock)
  const enIn = s.match(
    /^(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/i
  );
  if (enIn) {
    const months: Record<string, string> = {
      jan: "01",
      feb: "02",
      mar: "03",
      apr: "04",
      may: "05",
      jun: "06",
      jul: "07",
      aug: "08",
      sep: "09",
      oct: "10",
      nov: "11",
      dec: "12",
    };
    const mm = months[enIn[2].toLowerCase()];
    if (mm) {
      const dd = enIn[1].padStart(2, "0");
      const hh = enIn[4].padStart(2, "0");
      const mi = enIn[5];
      const ss = (enIn[6] ?? "00").padStart(2, "0");
      return `${enIn[3]}-${mm}-${dd}T${hh}:${mi}:${ss}+05:30`;
    }
  }
  return s;
}

/** Parse assorted timestamp strings to epoch ms (0 if unknown). */
export function parseDateTimeMs(
  value: string | number | Date | null | undefined,
  fallbackDate?: string
): number {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (typeof value === "number" && Number.isFinite(value)) return value;

  const str = String(value ?? "").trim();
  if (!str) return 0;

  const parsed = Date.parse(assumeIstIfNaive(str));
  if (!Number.isNaN(parsed)) return parsed;

  if (fallbackDate) {
    const combined = Date.parse(
      assumeIstIfNaive(`${fallbackDate}T${str}`)
    );
    if (!Number.isNaN(combined)) return combined;
    const spaced = Date.parse(assumeIstIfNaive(`${fallbackDate} ${str}`));
    if (!Number.isNaN(spaced)) return spaced;
  }

  return 0;
}

/**
 * Display date+time in IST. Handles ISO strings, Date objects, and legacy time-only
 * values when `fallbackDate` (YYYY-MM-DD) is provided.
 */
export function formatDateTimeIST(
  value: string | number | Date | null | undefined,
  fallbackDate?: string
): string {
  const ms = parseDateTimeMs(value, fallbackDate);
  if (ms > 0) {
    return `${new Date(ms).toLocaleString("en-IN", IST_DATETIME_FORMAT)} IST`;
  }

  const str = String(value ?? "").trim();
  if (!str && fallbackDate) return fallbackDate;
  if (!str) return "—";

  if (/\d{4}|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/i.test(str)) {
    return str;
  }

  if (fallbackDate) return `${fallbackDate} ${str}`.trim();
  return str;
}

/** Compact IST label for tables, e.g. `27 May 16:05` (full string in title/tooltip). */
export function formatDateTimeCompactIST(
  value: string | number | Date | null | undefined,
  fallbackDate?: string
): string {
  const ms = parseDateTimeMs(value, fallbackDate);
  if (ms > 0) {
    const d = new Date(ms);
    const year = d.toLocaleDateString("en-CA", { timeZone: IST, year: "numeric" });
    const nowYear = new Date().toLocaleDateString("en-CA", {
      timeZone: IST,
      year: "numeric",
    });
    const datePart = d.toLocaleDateString("en-IN", {
      ...IST_DATE_COMPACT_FORMAT,
      ...(year !== nowYear ? { year: "2-digit" as const } : {}),
    });
    const timePart = d.toLocaleTimeString("en-GB", {
      timeZone: IST,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    return `${datePart} ${timePart} IST`;
  }

  const full = formatDateTimeIST(value, fallbackDate);
  if (full === "—") return full;
  return full
    .replace(/ IST$/, "")
    .replace(/:\d{2}(?=\s*$)/, "")
    .replace(/,?\s*\d{4}/, "")
    .concat(" IST");
}

export function formatPercent(value: number): string {
  const sign = value >= 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

export function isMarketOpen(now = new Date()): boolean {
  const ist = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const hours = ist.getHours();
  const minutes = ist.getMinutes();
  const day = ist.getDay();

  if (day === 0 || day === 6) return false;
  if (isNseEquityHoliday(now)) return false;

  const timeInMinutes = hours * 60 + minutes;
  const marketOpen = 9 * 60 + 15; // 9:15 AM
  const marketClose = 15 * 60 + 30; // 3:30 PM

  return timeInMinutes >= marketOpen && timeInMinutes <= marketClose;
}

export function getMarketStatus(): string {
  if (isMarketOpen()) return "Market Open";

  const now = new Date();
  const ist = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const hours = ist.getHours();
  const minutes = ist.getMinutes();
  const timeInMinutes = hours * 60 + minutes;
  const marketOpen = 9 * 60 + 15;

  if (timeInMinutes < marketOpen) return "Pre-Market";
  return "Market Closed";
}

export function calculateSMA(data: number[], period: number): number[] {
  const result: number[] = [];
  for (let i = 0; i < data.length; i++) {
    if (i < period - 1) {
      result.push(NaN);
      continue;
    }
    const slice = data.slice(i - period + 1, i + 1);
    const sum = slice.reduce((a, b) => a + b, 0);
    result.push(sum / period);
  }
  return result;
}

export function calculateEMA(data: number[], period: number): number[] {
  const result: number[] = [];
  const multiplier = 2 / (period + 1);

  for (let i = 0; i < data.length; i++) {
    if (i < period - 1) {
      result.push(NaN);
      continue;
    }
    if (i === period - 1) {
      const slice = data.slice(0, period);
      const sma = slice.reduce((a, b) => a + b, 0) / period;
      result.push(sma);
      continue;
    }
    const ema = (data[i] - result[i - 1]) * multiplier + result[i - 1];
    result.push(ema);
  }
  return result;
}

export function calculateRSI(data: number[], period: number = 14): number[] {
  const result: number[] = [];
  const gains: number[] = [];
  const losses: number[] = [];

  for (let i = 0; i < data.length; i++) {
    if (i === 0) {
      result.push(NaN);
      continue;
    }

    const change = data[i] - data[i - 1];
    gains.push(change > 0 ? change : 0);
    losses.push(change < 0 ? Math.abs(change) : 0);

    if (i < period) {
      result.push(NaN);
      continue;
    }

    const avgGain = gains.slice(-period).reduce((a, b) => a + b, 0) / period;
    const avgLoss = losses.slice(-period).reduce((a, b) => a + b, 0) / period;

    if (avgLoss === 0) {
      result.push(100);
      continue;
    }

    const rs = avgGain / avgLoss;
    result.push(100 - 100 / (1 + rs));
  }
  return result;
}

export function calculateMACD(
  data: number[],
  fastPeriod: number = 12,
  slowPeriod: number = 26,
  signalPeriod: number = 9
): { macd: number[]; signal: number[]; histogram: number[] } {
  const fastEMA = calculateEMA(data, fastPeriod);
  const slowEMA = calculateEMA(data, slowPeriod);

  const macdLine: number[] = fastEMA.map((fast, i) => fast - slowEMA[i]);
  const validMacd = macdLine.filter((v) => !isNaN(v));
  const signalLine = calculateEMA(validMacd, signalPeriod);

  const paddedSignal = [
    ...Array(macdLine.length - signalLine.length).fill(NaN),
    ...signalLine,
  ];

  const histogram = macdLine.map((m, i) => m - paddedSignal[i]);

  return { macd: macdLine, signal: paddedSignal, histogram };
}

export function calculateBollingerBands(
  data: number[],
  period: number = 20,
  multiplier: number = 2
): { upper: number[]; middle: number[]; lower: number[] } {
  const sma = calculateSMA(data, period);
  const upper: number[] = [];
  const lower: number[] = [];

  for (let i = 0; i < data.length; i++) {
    if (i < period - 1) {
      upper.push(NaN);
      lower.push(NaN);
      continue;
    }

    const slice = data.slice(i - period + 1, i + 1);
    const mean = sma[i];
    const variance = slice.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / period;
    const stdDev = Math.sqrt(variance);

    upper.push(mean + multiplier * stdDev);
    lower.push(mean - multiplier * stdDev);
  }

  return { upper, middle: sma, lower };
}
