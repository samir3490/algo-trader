import {
  chargeOtherFees,
  resolveTradeCharges,
} from "@/lib/brokerage/trade-charges";
import { formatTradeDateTime } from "@/lib/paper-trades/normalize";
import { exportDateStamp } from "@/lib/export/csv";
import { buildXlsx, downloadXlsx, type ExcelCell } from "@/lib/export/xlsx";
import type { EnrichedPaperTrade } from "@/lib/strategies/strategy-performance";

export interface LiveTradeExportRow extends EnrichedPaperTrade {
  orderId?: string;
  status?: string;
  fromHistory?: boolean;
}

const HEADERS = [
  "Time (IST)",
  "Broker",
  "Symbol",
  "Exchange",
  "Strategy",
  "Side",
  "Qty",
  "Price",
  "Total",
  "Brokerage",
  "STT",
  "GST",
  "Other",
  "Total fees",
  "Fees estimated",
  "Cost",
  "Net P&L",
  "Order id",
  "Status",
  "Source",
];

function money(value: number | undefined): number | "" {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.round(value * 100) / 100
    : "";
}

export function liveTradesExcelRows(
  trades: LiveTradeExportRow[],
  brokerLabel: string
): ExcelCell[][] {
  const rows: ExcelCell[][] = [HEADERS];
  for (const trade of trades) {
    const charges = resolveTradeCharges(trade);
    const strategy =
      trade.displayStrategyNames?.filter(Boolean).join(", ") ||
      trade.displayStrategyName ||
      trade.strategyName ||
      "";
    rows.push([
      formatTradeDateTime(trade),
      brokerLabel,
      trade.symbol,
      trade.exchange || "NSE",
      strategy,
      trade.side,
      trade.qty,
      money(trade.price),
      money(trade.qty * trade.price),
      money(charges.brokerage),
      money(charges.stt),
      money(charges.gst),
      money(chargeOtherFees(charges)),
      money(charges.total),
      charges.estimated ? "Yes" : "No",
      trade.side === "SELL" ? money(trade.entryPrice) : "",
      trade.side === "SELL" ? money(trade.netPnl) : "",
      trade.orderId || "",
      trade.status || "",
      trade.fromHistory ? "History" : "Today",
    ]);
  }
  return rows;
}

export function downloadLiveTradesExcel(
  trades: LiveTradeExportRow[],
  brokerLabel: string
): void {
  const broker = brokerLabel.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-") || "broker";
  const bytes = buildXlsx(`${brokerLabel} trades`, liveTradesExcelRows(trades, brokerLabel));
  downloadXlsx(`live-trades-${broker}-${exportDateStamp()}.xlsx`, bytes);
}
