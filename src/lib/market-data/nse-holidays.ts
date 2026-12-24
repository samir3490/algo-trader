/** NSE equity trading holidays for 2026, from the exchange holiday list. */
export const NSE_EQUITY_HOLIDAYS_2026 = [
  "2026-01-15",
  "2026-01-26",
  "2026-03-03",
  "2026-03-26",
  "2026-03-31",
  "2026-04-03",
  "2026-04-14",
  "2026-05-01",
  "2026-05-28",
  "2026-06-26",
  "2026-09-14",
  "2026-10-02",
  "2026-10-20",
  "2026-11-10",
  "2026-11-24",
  "2026-12-25",
] as const;

/** NSE equity trading holidays for 2027, circular NSE/CMTR/78111. */
export const NSE_EQUITY_HOLIDAYS_2027 = [
  "2027-01-26",
  "2027-03-10",
  "2027-03-22",
  "2027-03-26",
  "2027-04-14",
  "2027-04-15",
  "2027-04-19",
  "2027-05-17",
  "2027-06-16",
  "2027-10-29",
] as const;

const HOLIDAYS = new Set<string>([
  ...NSE_EQUITY_HOLIDAYS_2026,
  ...NSE_EQUITY_HOLIDAYS_2027,
]);

export function istDateKey(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function isNseEquityHolidayKey(dateKey: string): boolean {
  return HOLIDAYS.has(dateKey);
}

export function isNseEquityHoliday(now = new Date()): boolean {
  return isNseEquityHolidayKey(istDateKey(now));
}
