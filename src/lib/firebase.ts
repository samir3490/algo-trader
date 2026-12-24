import {
  antiChurnSettingsPersistPatch,
  normalizeAppSettings,
} from "@/lib/settings/normalize-settings";
import { migrateChargeAndDailyLossDefaults } from "@/lib/settings/charge-daily-loss-migration";
import {
  paperChargeAdjustmentTotal,
  reconcileHistoricalPaperCharges,
} from "@/lib/portfolio/historical-charge-reconciliation";
import { PAPER_TRADE_HISTORY_LIMIT } from "@/lib/paper-trades/history-limit";
import { initializeApp, getApps } from "firebase/app";
import { getAuth } from "firebase/auth";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  Timestamp,
} from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyByeaBNfrEn_8i8Di8senf8rEqtQe0hii0",
  authDomain: "agrasen-technologies.firebaseapp.com",
  projectId: "agrasen-technologies",
  storageBucket: "agrasen-technologies.firebasestorage.app",
  messagingSenderId: "25276360178",
  appId: "1:25276360178:web:795e24fe883645203fb76b",
};

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
const db = getFirestore(app);

let _overrideUid: string | null = null;

export function setFirebaseUid(uid: string | null) {
  _overrideUid = uid;
}

export function getUserId(): string {
  if (_overrideUid) return _overrideUid;
  const auth = getAuth(app);
  return auth.currentUser?.uid || "default_user";
}

// ==================== PAPER TRADING ====================

export type {
  ExitReason,
  PaperPosition,
  PositionState,
} from "@/lib/portfolio/types";

import type { ExitReason, PaperPosition } from "@/lib/portfolio/types";

export interface PaperChargeAdjustment {
  id: string;
  time: string;
  reason: string;
  charges: number;
  cashBefore: number;
  cashAfter: number;
  tradeCount: number;
  startingBalance: number;
}

export interface PaperTradingState {
  balance: number;
  /** Aggregated view — synced from open positions. */
  holdings: PaperHolding[];
  /** Authoritative owned positions (one owner per symbol by default). */
  positions?: PaperPosition[];
  trades: PaperTrade[];
  updatedAt?: any;
  /** One-shot historical charge reconciliation has finished. */
  chargeReconciliationV1?: boolean;
  chargeReconciliationStatus?: "applied" | "already_net" | "reapplied" | "unresolved" | "unchanged";
  /** Separate cash adjustments. Historical fills are not rewritten. */
  chargeAdjustments?: PaperChargeAdjustment[];
}

export interface PaperHolding {
  symbol: string;
  exchange: string;
  qty: number;
  avgPrice: number;
  ltp: number;
  ownerStrategyId?: string;
  ownerStrategyName?: string;
  buySignalCount?: number;
  signalStrategyNames?: string[];
}

export interface PaperTrade {
  id: string;
  time: string;
  /** ISO timestamp for sorting (newest first). */
  executedAt?: string;
  symbol: string;
  exchange: string;
  side: "BUY" | "SELL";
  qty: number;
  price: number;
  date?: string;
  strategyId?: string;
  ownerStrategyId?: string;
  strategyName?: string;
  reason?: string;
  product?: string;
  charges?: number;
  brokerage?: number;
  stt?: number;
  gst?: number;
  exchangeCharges?: number;
  sebiFees?: number;
  stampDuty?: number;
  netPnl?: number;
  grossAmount?: number;
  entryTime?: string;
  entryPrice?: number;
  exitTime?: string;
  exitPrice?: number;
  exitReason?: ExitReason;
  buySignalCount?: number;
  signalStrategyNames?: string[];
}

import {
  resolvePaperStartingBalance,
  DEFAULT_PAPER_STARTING_BALANCE,
} from "@/lib/paper-trading/balance";
import { sanitizePaperTradingPayload } from "@/lib/paper-trading/firestore-sanitize";

const INITIAL_BALANCE = DEFAULT_PAPER_STARTING_BALANCE;

export async function getPaperTradingState(): Promise<
  PaperTradingState & { cloudUpdatedAtMs?: number }
> {
  try {
    const ref = doc(db, "users", getUserId(), "data", "paperTrading");
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      const updatedAt = data.updatedAt;
      let cloudUpdatedAtMs: number | undefined;
      if (updatedAt && typeof updatedAt.toMillis === "function") {
        cloudUpdatedAtMs = updatedAt.toMillis();
      } else if (updatedAt?.seconds) {
        cloudUpdatedAtMs = updatedAt.seconds * 1000;
      }
      const loaded: PaperTradingState = {
        balance: data.balance ?? INITIAL_BALANCE,
        holdings: data.holdings ?? [],
        positions: data.positions ?? [],
        trades: data.trades ?? [],
        chargeReconciliationV1: data.chargeReconciliationV1 === true,
        chargeReconciliationStatus: data.chargeReconciliationStatus,
        chargeAdjustments: Array.isArray(data.chargeAdjustments)
          ? data.chargeAdjustments
          : [],
      };
      const settings = await getSettings();
      const reconciled = reconcileHistoricalPaperCharges(
        loaded,
        resolvePaperStartingBalance(settings)
      );
      if (reconciled.changed) {
        await savePaperTradingState(reconciled.state).catch(() => {});
      }
      return {
        ...reconciled.state,
        cloudUpdatedAtMs,
      };
    }
  } catch (e) {
    console.error("Error loading paper trading state:", e);
  }
  return { balance: INITIAL_BALANCE, holdings: [], positions: [], trades: [] };
}

export async function savePaperTradingState(state: PaperTradingState): Promise<void> {
  try {
    const ref = doc(db, "users", getUserId(), "data", "paperTrading");
    const payload = sanitizePaperTradingPayload(state);
    await setDoc(
      ref,
      {
        ...payload,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (e) {
    console.error("Error saving paper trading state:", e);
    throw e;
  }
}

/** Remove paper order history from Firestore (Orders page reads this collection). */
export async function clearPaperOrders(): Promise<void> {
  try {
    const ref = collection(db, "users", getUserId(), "orders");
    const snap = await getDocs(query(ref, limit(500)));
    const deletes = snap.docs
      .filter((d) => {
        const mode = d.data().mode as string | undefined;
        return !mode || mode === "PAPER";
      })
      .map((d) => deleteDoc(d.ref));
    await Promise.all(deletes);
  } catch (e) {
    console.error("Error clearing paper orders:", e);
  }
}

export interface StrategyRunnerMeta {
  lastRunAt?: string;
  /** Last automated cron scan (weekdays, market hours). */
  lastCronAt?: string;
  /** IST date (YYYY-MM-DD) when daily P&L email was last sent. */
  lastDailyPnlEmailDate?: string;
  lastDailyPnlEmailAt?: string;
  /** Monday week key (YYYY-MM-DD) when weekly shortlist email was last sent. */
  lastWeeklyShortlistEmailWeekKey?: string;
  lastWeeklyShortlistEmailAt?: string;
  /** YYYY-MM of the previous month covered by the last monthly live performance email. */
  lastMonthlyLiveEmailMonthKey?: string;
  lastMonthlyLiveEmailAt?: string;
  /** Per-IST-day shortlist rollups (kept ~14 days) for weekly digest. */
  shortlistDayRollups?: Record<
    string,
    {
      dateIST: string;
      lastRanAt: string;
      scanCount: number;
      buySignals: number;
      tradesExecuted: number;
      ranked: { symbol: string; signalCount: number }[];
      bought: { symbol: string; reason: string }[];
      notBought: { symbol: string; signalCount: number; reason: string }[];
      skipReasonTotals: Record<string, number>;
    }
  >;
  lastScanSummary?: {
    ranAt: string;
    scanned: number;
    signalsFound: number;
    tradesExecuted: number;
    diagnostics?: {
      buySignals: number;
      sellSignals: number;
      buyDecisions: number;
      sellDecisions: number;
      skippedDecisions: number;
      gateBlocked: number;
      riskBlocked: number;
      dedupeBlocked: number;
      priceCorrections?: number;
      liveSignals: number;
      paperSignals: number;
      strengthDeferred?: number;
      slotsToFill?: number;
      buyQueueSize?: number;
      rankedBuyCandidates?: { symbol: string; signalCount: number }[];
      skipReasons: Record<string, number>;
      openPositions?: number;
      paperBalance?: number;
      maxPositions?: number;
      sizingSummary?: string;
      details?: Partial<
        Record<
          string,
          { symbol: string; meta?: string }[]
        >
      >;
    };
  };
}

export async function getStrategyRunnerMeta(): Promise<StrategyRunnerMeta> {
  try {
    const ref = doc(db, "users", getUserId(), "data", "strategyRunner");
    const snap = await getDoc(ref);
    if (snap.exists()) return snap.data() as StrategyRunnerMeta;
  } catch (e) {
    console.error("Error loading strategy runner meta:", e);
  }
  return {};
}

export async function clearStrategyRunnerState(): Promise<void> {
  try {
    const ref = doc(db, "users", getUserId(), "data", "strategyRunner");
    await setDoc(ref, {
      dedupeKeys: [],
      emailDedupeKeys: [],
      symbolCooldownUntil: {},
      symbolsLockedToday: {},
      lastRunAt: null,
      lastScanSummary: null,
      updatedAt: serverTimestamp(),
    });
  } catch (e) {
    console.error("Error clearing strategy runner state:", e);
  }
}

export async function applyPaperStartingBalanceIfFlat(): Promise<
  "applied" | "skipped_has_positions" | "error"
> {
  try {
    const settings = await getSettings();
    const starting = resolvePaperStartingBalance(settings);
    const paper = await getPaperTradingState();
    const open =
      paper.positions?.filter(
        (p) => p.state === "OPEN" || p.state === "PARTIAL_EXIT"
      ) ?? [];
    const hasHoldings = paper.holdings?.some((h) => (h.qty ?? 0) > 0);
    if (open.length > 0 || hasHoldings) return "skipped_has_positions";
    await savePaperTradingState({ ...paper, balance: starting });
    return "applied";
  } catch (e) {
    console.error("Error applying paper starting balance:", e);
    return "error";
  }
}

export async function resetPaperTrading(): Promise<void> {
  const settings = await getSettings();
  const starting = resolvePaperStartingBalance(settings);
  await clearPaperOrders();
  await clearStrategyRunnerState();
  const ref = doc(db, "users", getUserId(), "data", "paperTrading");
  await setDoc(ref, {
    balance: starting,
    holdings: [],
    positions: [],
    trades: [],
    updatedAt: serverTimestamp(),
  });
  try {
    const { appendUserAuditLog } = await import("@/lib/audit/user-audit-log");
    await appendUserAuditLog({
      severity: "INFO",
      source: "PaperTrading",
      message: `Paper portfolio reset — balance restored to ₹${starting.toLocaleString("en-IN")}; holdings, orders, and scan locks cleared.`,
    });
  } catch (e) {
    console.error("Reset succeeded but audit log write failed:", e);
  }
}

// ==================== WATCHLIST ====================

export interface WatchlistItem {
  symbol: string;
  exchange: string;
}

export async function getWatchlist(): Promise<WatchlistItem[]> {
  try {
    const ref = doc(db, "users", getUserId(), "data", "watchlist");
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data().items ?? [];
    }
  } catch (e) {
    console.error("Error loading watchlist:", e);
  }
  return [
    { symbol: "RELIANCE", exchange: "NSE" },
    { symbol: "TCS", exchange: "NSE" },
    { symbol: "HDFCBANK", exchange: "NSE" },
    { symbol: "INFY", exchange: "NSE" },
    { symbol: "SBIN", exchange: "NSE" },
  ];
}

export async function saveWatchlist(items: WatchlistItem[]): Promise<void> {
  try {
    const ref = doc(db, "users", getUserId(), "data", "watchlist");
    await setDoc(ref, { items, updatedAt: serverTimestamp() });
  } catch (e) {
    console.error("Error saving watchlist:", e);
  }
}

// ==================== SETTINGS ====================

export interface AppSettings {
  defaultExchange: string;
  /** Live Zerodha default product (MIS/CNC/NRML). */
  defaultProduct: string;
  defaultOrderType: string;
  /** Legacy share count — paper strategies use paperOrderNotional instead. */
  defaultQuantity: number;
  /** Target rupee value per paper BUY (default ₹1,00,000). */
  paperOrderNotional: number;
  /** Hard cap per paper BUY — applies to all sizing modes (default ₹5,00,000). */
  paperMaxOrderValue: number;
  /** Minimum rupee turnover per paper BUY (default ₹25,000). Set 0 to disable. */
  paperMinOrderValue: number;
  /** Paper simulated product — delivery (CNC) recommended. */
  paperDefaultProduct: "CNC" | "MIS";
  maxOrderValue: number;
  maxDailyLoss: number;
  /** Max ₹ notional for a single live BUY (default ₹5,000). */
  liveOrderNotional: number;
  /** Max ₹ total deployed in live positions/holdings for algo buys (default ₹50,000). */
  liveCapitalLimit: number;
  /** Master switch: cron may place real broker orders when ENABLE_LIVE_TRADING is also true. */
  liveAutoTradingEnabled: boolean;
  /**
   * Which broker executes live algo orders. Default zerodha — existing setup unchanged.
   * Set to "dhan" after connecting Dhan in Settings.
   */
  /** zerodha | dhan | both — both mirrors live algo fills to Zerodha and Dhan. */
  activeLiveBroker?: "zerodha" | "dhan" | "both";
  /** @deprecated Retired — use liveOrderNotional. Kept for Firestore compat. */
  liveRuleFixedOrderNotional: boolean;
  /** @deprecated Retired — use liveStopLossPercent / trail fields. */
  liveRuleBasicExits2and5: boolean;
  /** @deprecated Retired — use liveMaxPositions. */
  liveRuleMaxPositions10: boolean;
  liveRuleStrategySellsOff: boolean;
  liveRuleClearRebuyLocks: boolean;
  liveRulePreferStrongSectors: boolean;
  /** @deprecated Retired — use liveMinBuySignals. */
  liveRuleMinBuySignals3: boolean;
  liveRuleAutoSeedUniverse: boolean;
  liveRuleEnforceCapitalLimits: boolean;
  liveRuleRegimeWeighting: boolean;
  liveRuleEntryConnectedExits: boolean;
  liveRuleNotifyEmailDigest: boolean;
  liveRuleNotifyRiskExits: boolean;
  liveRuleNotifyWeeklyShortlist: boolean;
  paperStartingBalance: number;
  simulateBrokerage: boolean;
  stopLossPercent: number;
  takeProfitPercent: number;
  autoStopLoss: boolean;
  autoTakeProfit: boolean;
  maxPositions: number;
  squareOffTime: string;
  notifyOrders: boolean;
  /** One email per strategy scan with all trades (recommended). */
  notifyEmailDigest: boolean;
  /** SKIPPED / failed paper orders — off by default (very noisy). */
  notifySkipped: boolean;
  /** Stop-loss / take-profit exit emails. */
  notifyRiskExits: boolean;
  notifySignals: boolean;
  notifyPnl: boolean;
  /** Weekly shortlist digest (bought vs not bought). Default on. */
  notifyWeeklyShortlist: boolean;
  /** Monthly live trading performance email (1st of month, previous month). Default on. */
  notifyLiveMonthlyPerformance: boolean;
  /**
   * Legacy Rules toggles (retired). Numeric knobs are editable fields instead.
   * Normalize forces these false after a one-shot bake into the matching fields.
   */
  ruleFixedNotional1L: boolean;
  ruleBasicExits2and5: boolean;
  ruleMaxPositions25: boolean;
  ruleStrategySellsOff: boolean;
  ruleClearRebuyLocks: boolean;
  rulePreferStrongSectors: boolean;
  /** @deprecated Retired — use minBuySignals. */
  ruleMinBuySignals2: boolean;
  ruleAutoSeedUniverse: boolean;
  /** Min distinct strategy BUY signals required for a paper entry (default 1). */
  minBuySignals: number;
  /** Min distinct strategy BUY signals required for a live entry (default 1). */
  liveMinBuySignals: number;
  /** Minutes before same symbol can be bought after a sell (default 1 week). */
  rebuyCooldownMinutes: number;
  /** Max complete buy→sell cycles per symbol per day. */
  maxRoundTripsPerSymbolPerDay: number;
  /** Block buying a symbol again on the same day after any sell. */
  noSameDayRebuyAfterSell: boolean;
  /** Minimum minutes to hold before a strategy SELL (risk exits ignore this). */
  minHoldMinutesBeforeSell: number;
  /** When true, strategy SELL signals exit paper positions after min-hold (buys run first each scan). */
  enableStrategySellSignals: boolean;
  /** Min strategy SELL signals on a symbol before strategy exit (weak single signals hold for trailing). */
  strategySellMinSignals: number;
  /** Paper position sizing: fixed rupee notional, % of balance, or ATR-risk. */
  positionSizingMode: "notional" | "portfolio_pct" | "atr_risk";
  /** % of paper balance per BUY when positionSizingMode is portfolio_pct. */
  positionPct: number;
  /** % of balance at risk per trade when positionSizingMode is atr_risk. */
  atrRiskPct: number;
  /** ATR lookback for atr_risk sizing. */
  atrPeriod: number;
  /** Stop distance = multiplier × ATR (e.g. 2 = 2×ATR stop) for position sizing. */
  atrStopMultiplier: number;
  /** Ratchet stop from position high-water mark. */
  autoTrailingStop: boolean;
  /** Stage-1 trail % from peak after ~+2% profit. */
  trailingStopPercent: number;
  /**
   * Stage-2 trail % from peak after takeProfitPercent (default +5%).
   * Replaces hard take-profit exit — winners keep trailing instead of flat +5% sell.
   */
  trailingStopAfterTargetPercent: number;
  /** Close positions held longer than N days (0 = off). */
  maxHoldDays: number;
  /** Close if held N days without min gain (0 = off). */
  noProgressDays: number;
  /** Min % gain required to avoid no-progress exit. */
  noProgressMinPct: number;
  /** Auto-pause strategy instances with rolling realized loss. */
  autoPauseEnabled: boolean;
  autoPauseLookbackDays: number;
  /** Pause when rolling loss exceeds this rupee amount. */
  autoPauseMaxLoss: number;
  /** Weight BUY signals by index ADX regime (Nifty ^NSEI). */
  enableRegimeWeighting: boolean;
  /** Only count SELL signals compatible with entry archetype. */
  enableEntryConnectedExits: boolean;
  regimeIndexSymbol: string;
  regimeAdxPeriod: number;
  regimeAdxThreshold: number;
  regimeAdxSlopeWindow: number;
  /** RSI overbought for SELL when entry was momentum/breakout. */
  momentumRsiOverbought: number;
  /** When true, live auto-trading uses paper automation fields. Default false. */
  liveMirrorPaperAutomation: boolean;
  liveEnableRegimeWeighting?: boolean;
  liveEnableEntryConnectedExits?: boolean;
  liveRegimeAdxThreshold?: number;
  liveMomentumRsiOverbought?: number;
  liveStopLossPercent?: number;
  liveTakeProfitPercent?: number;
  liveAutoStopLoss?: boolean;
  liveAutoTakeProfit?: boolean;
  liveMaxPositions?: number;
  liveEnableStrategySellSignals?: boolean;
  liveStrategySellMinSignals?: number;
  liveAutoTrailingStop?: boolean;
  liveTrailingStopPercent?: number;
  liveTrailingStopAfterTargetPercent?: number;
  liveMinHoldMinutesBeforeSell?: number;
  liveMaxHoldDays?: number;
  liveNoProgressDays?: number;
  liveNoProgressMinPct?: number;
  /** One-shot migration of stored charge and daily-loss defaults. */
  chargeAndDailyLossDefaultsV1?: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  defaultExchange: "NSE",
  defaultProduct: "CNC",
  defaultOrderType: "MARKET",
  defaultQuantity: 1,
  paperOrderNotional: 100_000,
  paperMaxOrderValue: 500_000,
  paperMinOrderValue: 25_000,
  paperDefaultProduct: "CNC",
  maxOrderValue: 5_000,
  maxDailyLoss: 50_000,
  liveOrderNotional: 5_000,
  liveCapitalLimit: 50_000,
  liveAutoTradingEnabled: false,
  activeLiveBroker: "zerodha",
  liveRuleFixedOrderNotional: false,
  liveRuleBasicExits2and5: false,
  liveRuleMaxPositions10: false,
  liveRuleStrategySellsOff: true,
  liveRuleClearRebuyLocks: false,
  liveRulePreferStrongSectors: true,
  liveRuleMinBuySignals3: false,
  liveRuleAutoSeedUniverse: true,
  liveRuleEnforceCapitalLimits: true,
  liveRuleRegimeWeighting: true,
  liveRuleEntryConnectedExits: true,
  liveRuleNotifyEmailDigest: true,
  liveRuleNotifyRiskExits: true,
  liveRuleNotifyWeeklyShortlist: true,
  liveMirrorPaperAutomation: false,
  paperStartingBalance: 1000000,
  simulateBrokerage: true,
  stopLossPercent: 4,
  takeProfitPercent: 5,
  autoStopLoss: true,
  autoTakeProfit: true,
  maxPositions: 10,
  squareOffTime: "15:15",
  notifyOrders: true,
  notifyEmailDigest: true,
  notifySkipped: false,
  notifyRiskExits: true,
  notifySignals: false,
  notifyPnl: false,
  notifyWeeklyShortlist: true,
  notifyLiveMonthlyPerformance: true,
  ruleFixedNotional1L: false,
  ruleBasicExits2and5: false,
  ruleMaxPositions25: false,
  ruleStrategySellsOff: true,
  ruleClearRebuyLocks: false,
  rulePreferStrongSectors: true,
  ruleMinBuySignals2: false,
  ruleAutoSeedUniverse: true,
  minBuySignals: 1,
  liveMinBuySignals: 1,
  liveStopLossPercent: 4,
  liveTakeProfitPercent: 5,
  liveMaxPositions: 10,
  rebuyCooldownMinutes: 10080,
  maxRoundTripsPerSymbolPerDay: 1,
  noSameDayRebuyAfterSell: true,
  minHoldMinutesBeforeSell: 0,
  enableStrategySellSignals: false,
  strategySellMinSignals: 2,
  positionSizingMode: "notional",
  positionPct: 10,
  atrRiskPct: 0.5,
  atrPeriod: 14,
  atrStopMultiplier: 2,
  autoTrailingStop: true,
  trailingStopPercent: 2,
  trailingStopAfterTargetPercent: 2,
  liveAutoTrailingStop: true,
  liveTrailingStopPercent: 2,
  liveTrailingStopAfterTargetPercent: 2,
  maxHoldDays: 0,
  noProgressDays: 0,
  noProgressMinPct: 0.5,
  autoPauseEnabled: false,
  autoPauseLookbackDays: 14,
  autoPauseMaxLoss: 5000,
  enableRegimeWeighting: true,
  enableEntryConnectedExits: true,
  regimeIndexSymbol: "^NSEI",
  regimeAdxPeriod: 14,
  regimeAdxThreshold: 23,
  regimeAdxSlopeWindow: 5,
  momentumRsiOverbought: 85,
};

export async function getSettings(): Promise<AppSettings> {
  try {
    const ref = doc(db, "users", getUserId(), "data", "settings");
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const raw = snap.data() as Record<string, unknown>;
      const before = {
        ...DEFAULT_SETTINGS,
        ...raw,
      } as AppSettings;
      const normalized = normalizeAppSettings(before);
      const migrated = migrateChargeAndDailyLossDefaults(raw, normalized);
      const after = migrated.settings;
      const patch: Partial<AppSettings> & Record<string, unknown> = {
        ...(antiChurnSettingsPersistPatch(before, after) ?? {}),
        ...(migrated.patch ?? {}),
      };
      // One-shot: allow buys with fewer than 3 strategy signals.
      if (raw.minBuySignalsRelaxedV1 !== true) {
        after.ruleMinBuySignals2 = false;
        after.liveRuleMinBuySignals3 = false;
        patch.ruleMinBuySignals2 = false;
        patch.liveRuleMinBuySignals3 = false;
        patch.minBuySignalsRelaxedV1 = true;
      }
      // One-shot: ensure trailing stop is ON for paper + live.
      if (raw.trailingStopForcedV1 !== true) {
        after.autoTrailingStop = true;
        after.liveAutoTrailingStop = true;
        if (!(after.trailingStopPercent > 0)) after.trailingStopPercent = 2;
        if (!(after.trailingStopAfterTargetPercent > 0)) {
          after.trailingStopAfterTargetPercent = after.trailingStopPercent;
        }
        if (!(Number(after.liveTrailingStopPercent) > 0)) {
          after.liveTrailingStopPercent = 2;
        }
        if (!(Number(after.liveTrailingStopAfterTargetPercent) > 0)) {
          after.liveTrailingStopAfterTargetPercent =
            after.liveTrailingStopPercent ?? 2;
        }
        patch.autoTrailingStop = true;
        patch.liveAutoTrailingStop = true;
        patch.trailingStopPercent = after.trailingStopPercent;
        patch.trailingStopAfterTargetPercent =
          after.trailingStopAfterTargetPercent;
        patch.liveTrailingStopPercent = after.liveTrailingStopPercent ?? 2;
        patch.liveTrailingStopAfterTargetPercent =
          after.liveTrailingStopAfterTargetPercent ?? 2;
        patch.trailingStopForcedV1 = true;
      }
      if (Object.keys(patch).length > 0) {
        void saveSettings(patch).catch(() => {});
      }
      return after;
    }
  } catch (e) {
    console.error("Error loading settings:", e);
  }
  return normalizeAppSettings(DEFAULT_SETTINGS);
}

export async function saveSettings(settings: Partial<AppSettings>): Promise<void> {
  const ref = doc(db, "users", getUserId(), "data", "settings");
  await setDoc(ref, { ...settings, updatedAt: serverTimestamp() }, { merge: true });
}

/** Algo-only live capital counters (independent of full Zerodha holdings). */
export async function getLiveAlgoQuota(): Promise<{
  deployed: number;
  openCount: number;
  tradesToday: number;
  buyNotionalToday: number;
}> {
  try {
    const ref = doc(db, "users", getUserId(), "data", "liveTrading");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return { deployed: 0, openCount: 0, tradesToday: 0, buyNotionalToday: 0 };
    }
    const d = snap.data();
    return {
      deployed: Math.max(0, Number(d.algoDeployedCapital ?? 0) || 0),
      openCount: Math.max(
        0,
        Number(d.algoOpenCount ?? (Array.isArray(d.algoOpenSymbols) ? d.algoOpenSymbols.length : 0)) ||
          0
      ),
      tradesToday: Math.max(0, Number(d.algoTradesToday ?? 0) || 0),
      buyNotionalToday: Math.max(0, Number(d.algoBuyNotionalToday ?? 0) || 0),
    };
  } catch {
    return { deployed: 0, openCount: 0, tradesToday: 0, buyNotionalToday: 0 };
  }
}

// ==================== STRATEGIES ====================

export interface ActiveStrategy {
  id: string;
  name: string;
  symbol: string;
  exchange: string;
  timeframe: string;
  mode: "paper" | "live";
  params: Record<string, number>;
  status: "running" | "paused" | "stopped";
  createdAt: string;
  signals: number;
  pnl: number;
  lastRunAt?: string;
  lastSignalReason?: string;
  /** Multi-symbol universe — scans all symbols on one instance. */
  symbols?: string[];
  universe?: "nifty50" | "banknifty" | "top100" | "nse" | "custom";
  /** Keep top N BUY signals by confidence per universe scan (0 = all). */
  universeTopN?: number;
}

export async function getActiveStrategies(): Promise<ActiveStrategy[]> {
  try {
    const ref = doc(db, "users", getUserId(), "data", "strategies");
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data().items ?? [];
    }
  } catch (e) {
    console.error("Error loading strategies:", e);
  }
  return [];
}

export async function saveActiveStrategies(strategies: ActiveStrategy[]): Promise<void> {
  try {
    const ref = doc(db, "users", getUserId(), "data", "strategies");
    await setDoc(ref, { items: strategies, updatedAt: serverTimestamp() });
  } catch (e) {
    console.error("Error saving strategies:", e);
  }
}

// ==================== ZERODHA ACCOUNTS ====================

export interface ZerodhaAccount {
  kiteUserId: string;
  userName: string;
  email: string;
  broker: string;
  connectedAt: string;
  label?: string;
}

export async function getZerodhaAccounts(): Promise<ZerodhaAccount[]> {
  try {
    const ref = collection(db, "users", getUserId(), "zerodha_accounts");
    const snap = await getDocs(ref);
    return snap.docs.map((d) => d.data() as ZerodhaAccount);
  } catch (e) {
    console.error("Error loading Zerodha accounts:", e);
    return [];
  }
}

export async function saveZerodhaAccount(account: ZerodhaAccount): Promise<void> {
  try {
    const ref = doc(db, "users", getUserId(), "zerodha_accounts", account.kiteUserId);
    await setDoc(ref, { ...account, updatedAt: serverTimestamp() }, { merge: true });
  } catch (e) {
    console.error("Error saving Zerodha account:", e);
  }
}

export async function removeZerodhaAccount(kiteUserId: string): Promise<void> {
  try {
    const ref = doc(db, "users", getUserId(), "zerodha_accounts", kiteUserId);
    await deleteDoc(ref);
  } catch (e) {
    console.error("Error removing Zerodha account:", e);
  }
}

export async function updateZerodhaAccountLabel(kiteUserId: string, label: string): Promise<void> {
  try {
    const ref = doc(db, "users", getUserId(), "zerodha_accounts", kiteUserId);
    await updateDoc(ref, { label, updatedAt: serverTimestamp() });
  } catch (e) {
    console.error("Error updating account label:", e);
  }
}

// ==================== ORDER HISTORY ====================

export interface OrderRecord {
  id: string;
  time: string;
  symbol: string;
  exchange: string;
  side: "BUY" | "SELL";
  qty: number;
  price: number;
  orderType: string;
  product: string;
  mode: "PAPER" | "LIVE";
  status: string;
  orderId?: string;
  date: string;
  strategyId?: string;
  strategyName?: string;
  reason?: string;
  /** Buy avg used for this SELL (live risk / broker lot). */
  entryPrice?: number;
  /** Realized P&L for SELL fills when FIFO history is incomplete. */
  netPnl?: number;
  /** Live broker that placed this fill. Older rows may omit it. */
  broker?: "dhan" | "zerodha";
}

export async function saveOrder(order: OrderRecord): Promise<void> {
  try {
    const ref = doc(db, "users", getUserId(), "orders", order.id);
    await setDoc(ref, { ...order, createdAt: serverTimestamp() });
  } catch (e) {
    console.error("Error saving order:", e);
  }
}

export async function getOrders(
  maxCount = PAPER_TRADE_HISTORY_LIMIT
): Promise<OrderRecord[]> {
  const ref = collection(db, "users", getUserId(), "orders");
  try {
    const q = query(ref, orderBy("createdAt", "desc"), limit(maxCount));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as OrderRecord), id: d.id }));
  } catch (e) {
    // Missing createdAt / index — fall back so LIVE history still loads.
    console.error("Error loading orders (createdAt query):", e);
    try {
      const snap = await getDocs(query(ref, limit(maxCount)));
      const rows = snap.docs.map((d) => ({
        ...(d.data() as OrderRecord),
        id: d.id,
      }));
      return rows.sort((a, b) =>
        String(b.time || b.date || "").localeCompare(String(a.time || a.date || ""))
      );
    } catch (e2) {
      console.error("Error loading orders (fallback):", e2);
      return [];
    }
  }
}

/**
 * LIVE fills only — avoids paper order history crowding out older live trades
 * when both share users/{uid}/orders ordered by createdAt.
 */
export async function getLiveOrders(
  maxCount = PAPER_TRADE_HISTORY_LIMIT
): Promise<OrderRecord[]> {
  const ref = collection(db, "users", getUserId(), "orders");
  try {
    const q = query(
      ref,
      where("mode", "==", "LIVE"),
      orderBy("createdAt", "desc"),
      limit(maxCount)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as OrderRecord), id: d.id }));
  } catch (e) {
    console.error("Error loading LIVE orders (mode query):", e);
    try {
      // No composite index yet — pull a wide newest window and filter.
      const wide = await getOrders(Math.max(maxCount, PAPER_TRADE_HISTORY_LIMIT));
      return wide.filter((o) => {
        const mode = String(o.mode || "").toUpperCase();
        if (mode === "LIVE") return true;
        if (mode === "PAPER") return false;
        return Boolean(o.id?.startsWith("live-"));
      });
    } catch (e2) {
      console.error("Error loading LIVE orders (fallback):", e2);
      return [];
    }
  }
}

export { db, app };
