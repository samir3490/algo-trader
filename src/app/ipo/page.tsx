"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { zerodhaFetch } from "@/lib/zerodha/client-fetch";
import { cn, formatDateTimeCompactIST } from "@/lib/utils";
import type {
  PrivateMarketKind,
  RiskLevel,
  ScoredPrivateMarketItem,
  StrengthLabel,
} from "@/lib/private-markets/types";

type FilterKey = "all" | PrivateMarketKind;
type SortKey =
  | "score"
  | "name"
  | "gmp"
  | "subscription"
  | "risk"
  | "minInvestment"
  | "closeDate";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "ipo", label: "IPO" },
  { key: "unlisted", label: "Unlisted" },
  { key: "lvx", label: "LVX" },
  { key: "corporate_bond", label: "Corp bond" },
  { key: "govt_bond", label: "Govt bond" },
  { key: "ncd", label: "NCD" },
  { key: "reit", label: "REIT" },
  { key: "invit", label: "InvIT" },
  { key: "rights", label: "Rights" },
  { key: "buyback", label: "Buyback" },
];

const STRENGTH_OPTS: { key: "" | StrengthLabel; label: string }[] = [
  { key: "", label: "Any score" },
  { key: "Strong", label: "Strong" },
  { key: "Watch", label: "Watch" },
  { key: "Weak", label: "Weak" },
];

const RISK_OPTS: { key: "" | RiskLevel; label: string }[] = [
  { key: "", label: "Any risk" },
  { key: "Low", label: "Low" },
  { key: "Medium", label: "Medium" },
  { key: "High", label: "High" },
  { key: "Critical", label: "Critical" },
];

const SEGMENT_OPTS = [
  { key: "", label: "Any board" },
  { key: "main", label: "Mainboard" },
  { key: "sme", label: "SME" },
];

const STATUS_OPTS = [
  { key: "", label: "Any status" },
  { key: "open", label: "Open" },
  { key: "upcoming", label: "Upcoming" },
  { key: "closed", label: "Closed" },
];

const SORT_OPTS: { key: SortKey; label: string }[] = [
  { key: "score", label: "Score" },
  { key: "gmp", label: "GMP" },
  { key: "subscription", label: "Subscription" },
  { key: "risk", label: "Risk" },
  { key: "minInvestment", label: "Min ticket" },
  { key: "closeDate", label: "Close date" },
  { key: "name", label: "Name" },
];

function strengthClass(label: StrengthLabel): string {
  if (label === "Strong")
    return "bg-emerald-50 text-emerald-800 border border-emerald-200";
  if (label === "Watch")
    return "bg-amber-50 text-amber-900 border border-amber-200";
  return "bg-rose-50 text-rose-800 border border-rose-200";
}

function riskClass(risk: RiskLevel): string {
  if (risk === "Low") return "text-emerald-700";
  if (risk === "Medium") return "text-amber-700";
  if (risk === "High") return "text-orange-700";
  return "text-rose-700 font-semibold";
}

function kindClass(kind: string): string {
  if (kind === "ipo") return "bg-sky-50 text-sky-800 border border-sky-200";
  if (kind === "unlisted")
    return "bg-violet-50 text-violet-800 border border-violet-200";
  if (kind === "lvx")
    return "bg-fuchsia-50 text-fuchsia-800 border border-fuchsia-200";
  if (kind === "reit" || kind === "invit")
    return "bg-teal-50 text-teal-800 border border-teal-200";
  if (kind === "rights" || kind === "buyback")
    return "bg-orange-50 text-orange-800 border border-orange-200";
  return "bg-slate-50 text-slate-800 border border-slate-200";
}

function fmtLotIssue(row: ScoredPrivateMarketItem): string {
  const parts: string[] = [];
  if (row.lotSize != null) parts.push(`Lot ${row.lotSize}`);
  if (row.issueSizeCr != null)
    parts.push(`₹${row.issueSizeCr.toLocaleString("en-IN")} Cr`);
  return parts.join(" · ") || "—";
}

function fmtNum(n?: number, digits = 1): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return n.toFixed(digits);
}

function fmtGmp(row: ScoredPrivateMarketItem): string {
  if (row.gmp == null) return "—";
  const pct = row.gmpPct != null ? ` (${fmtNum(row.gmpPct)}%)` : "";
  return `₹${row.gmp}${pct}`;
}

/** IPO: highest issue price; unlisted: mentioned / LTP price. */
function fmtDisplayPrice(row: ScoredPrivateMarketItem): string {
  if (row.kind === "ipo") {
    if (row.priceHigh != null && Number.isFinite(row.priceHigh)) {
      return `₹${row.priceHigh.toLocaleString("en-IN")}`;
    }
    if (row.priceText) return row.priceText;
    return "—";
  }
  // Unlisted / LVX — mentioned or live mark
  if (row.paper?.ltp != null && Number.isFinite(row.paper.ltp)) {
    return `₹${row.paper.ltp.toLocaleString("en-IN")}`;
  }
  if (row.priceHigh != null && Number.isFinite(row.priceHigh)) {
    return `₹${row.priceHigh.toLocaleString("en-IN")}`;
  }
  if (row.priceLow != null && Number.isFinite(row.priceLow)) {
    return `₹${row.priceLow.toLocaleString("en-IN")}`;
  }
  if (row.priceText) return row.priceText;
  return "—";
}

function fmtMoney(n?: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  return `₹${n.toLocaleString("en-IN")}`;
}

function fmtPnl(pct?: number | null): string {
  if (pct == null || !Number.isFinite(pct)) return "—";
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(1)}%`;
}

function opportunityDates(row: ScoredPrivateMarketItem): string {
  const parts: string[] = [];
  if (row.openDate) parts.push(`Open ${row.openDate}`);
  if (row.closeDate) parts.push(`Close ${row.closeDate}`);
  if (row.listingDate) parts.push(`List ${row.listingDate}`);
  if (row.paper?.boughtAt) {
    parts.push(`Bought ${formatDateTimeCompactIST(row.paper.boughtAt)}`);
  }
  return parts.join(" · ");
}

function pnlClass(pct?: number | null): string {
  if (pct == null || !Number.isFinite(pct)) return "text-text-tertiary";
  if (pct > 0) return "text-emerald-700 font-medium";
  if (pct < 0) return "text-rose-700 font-medium";
  return "text-text-secondary";
}

const selectClass =
  "rounded-lg border border-border bg-bg-secondary px-2.5 py-2 text-sm text-text-primary outline-none focus:border-accent";

export default function IpoPage() {
  const { user } = useAuth();
  const [filter, setFilter] = useState<FilterKey>("all");
  const [q, setQ] = useState("");
  const [strength, setStrength] = useState<"" | StrengthLabel>("");
  const [risk, setRisk] = useState<"" | RiskLevel>("");
  const [segment, setSegment] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<SortKey>("score");
  const [redFlagsOnly, setRedFlagsOnly] = useState(false);
  const [items, setItems] = useState<ScoredPrivateMarketItem[]>([]);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [sellingId, setSellingId] = useState<string | null>(null);
  const [buyMsg, setBuyMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const paperSummary = useMemo(() => {
    const held = items.filter((i) => i.paper);
    const invested = held.reduce((s, i) => s + (i.paper?.invested || 0), 0);
    const current = held.reduce((s, i) => s + (i.paper?.currentValue || 0), 0);
    const pnlPct =
      invested > 0
        ? Math.round(((current - invested) / invested) * 1000) / 10
        : null;
    return { count: held.length, invested, current, pnlPct };
  }, [items]);

  const load = useCallback(async () => {
    if (!user) return;
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filter !== "all") params.set("kind", filter);
      if (q.trim()) params.set("q", q.trim());
      if (strength) params.set("strength", strength);
      if (risk) params.set("risk", risk);
      if (segment) params.set("segment", segment);
      if (status) params.set("status", status);
      if (sort) params.set("sort", sort);
      if (redFlagsOnly) params.set("redFlags", "1");
      const res = await zerodhaFetch(user, `/api/ipo?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to load");
        setItems([]);
        return;
      }
      setItems(data.items || []);
      setFetchedAt(data.fetchedAt || null);
      setSources(data.sources || []);
      setErrors(data.errors || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user, filter, q, strength, risk, segment, status, sort, redFlagsOnly]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const paperBuy = async (row: ScoredPrivateMarketItem) => {
    if (!user || buyingId || sellingId) return;
    setBuyingId(row.id);
    setBuyMsg(null);
    try {
      const res = await zerodhaFetch(user, "/api/ipo/paper", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ opportunityId: row.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBuyMsg(data.error || "Paper buy failed");
        return;
      }
      setBuyMsg(
        data.position?.notes ||
          data.message ||
          "Paper buy recorded (not a real order)"
      );
      await load();
    } catch (e) {
      setBuyMsg(e instanceof Error ? e.message : "Paper buy failed");
    } finally {
      setBuyingId(null);
    }
  };

  const paperSell = async (row: ScoredPrivateMarketItem) => {
    if (!user || !row.paper || buyingId || sellingId) return;
    setSellingId(row.id);
    setBuyMsg(null);
    try {
      const res = await zerodhaFetch(user, "/api/ipo/paper", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ opportunityId: row.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBuyMsg(data.error || "Could not clear paper lot");
        return;
      }
      setBuyMsg(`Cleared paper lot for ${row.name}`);
      await load();
    } catch (e) {
      setBuyMsg(e instanceof Error ? e.message : "Could not clear paper lot");
    } finally {
      setSellingId(null);
    }
  };

  const clearAllPaper = async () => {
    if (!user || paperSummary.count === 0) return;
    setSellingId("__all__");
    setBuyMsg(null);
    try {
      const res = await zerodhaFetch(user, "/api/ipo/paper", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearAll: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBuyMsg(data.error || "Could not clear paper book");
        return;
      }
      setBuyMsg("All paper lots cleared");
      await load();
    } catch (e) {
      setBuyMsg(e instanceof Error ? e.message : "Could not clear paper book");
    } finally {
      setSellingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Building2 className="h-6 w-6 text-accent" />
            <h1 className="text-2xl font-bold text-text-primary">
              IPO &amp; Private Markets
            </h1>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-text-secondary">
            Research-only opportunity analysis. Missing fields show as unavailable
            — nothing is invented. No apply or trade from this page.
          </p>
          <p className="mt-1 text-xs text-text-tertiary">
            {fetchedAt
              ? `Updated ${formatDateTimeCompactIST(fetchedAt)} IST`
              : ""}
            {sources.length ? ` · ${sources.join(", ")}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={async () => {
            if (!user) return;
            setRefreshing(true);
            try {
              await zerodhaFetch(user, "/api/ipo/refresh", { method: "POST" });
            } catch {
              /* reload anyway */
            }
            await load();
          }}
          className="inline-flex items-center gap-2 self-start rounded-lg border border-border bg-bg-secondary px-4 py-2 text-sm font-medium text-text-secondary transition-colors hover:bg-bg-tertiary hover:text-text-primary disabled:opacity-50"
        >
          {refreshing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          Refresh
        </button>
      </div>

      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
        <p className="font-medium">Paper Buy is tracking only — not a real order</p>
        <p className="mt-0.5 text-amber-900/90">
          IPO paper buy = 1 lot at issue price. Unlisted = 1 share at UnlistedZone
          LTP. Use Invested / % P&amp;L later to check if your score signals were
          useful. This tab never applies to an IPO or places a broker trade.
        </p>
      </div>

      {buyMsg && (
        <div className="rounded-xl border border-border bg-bg-secondary px-4 py-3 text-sm text-text-secondary">
          {buyMsg}
        </div>
      )}

      {paperSummary.count > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-bg-secondary px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-text-secondary">
            <span className="font-medium text-text-primary">
              Paper book · {paperSummary.count} lot
              {paperSummary.count === 1 ? "" : "s"}
            </span>
            <span className="mx-2 text-text-tertiary">·</span>
            Invested {fmtMoney(paperSummary.invested)}
            <span className="mx-2 text-text-tertiary">·</span>
            Mark {fmtMoney(paperSummary.current)}
            <span className="mx-2 text-text-tertiary">·</span>
            <span className={pnlClass(paperSummary.pnlPct)}>
              {fmtPnl(paperSummary.pnlPct)}
            </span>
          </div>
          <button
            type="button"
            disabled={!!sellingId}
            onClick={() => void clearAllPaper()}
            className="self-start rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-text-secondary hover:bg-bg-hover disabled:opacity-50"
          >
            {sellingId === "__all__" ? "Clearing…" : "Clear all paper"}
          </button>
        </div>
      )}

      {errors.length > 0 && (
        <div className="rounded-xl border border-border bg-bg-secondary px-4 py-3 text-sm text-text-secondary">
          <p className="font-medium text-text-primary">Partial data</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex w-full gap-1 overflow-x-auto rounded-xl border border-border bg-bg-secondary p-1 sm:w-fit">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors",
                  filter === f.key
                    ? "bg-accent text-white shadow-sm"
                    : "text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search…"
              className="w-full rounded-lg border border-border bg-bg-secondary py-2 pl-10 pr-3 text-sm text-text-primary placeholder-text-tertiary outline-none focus:border-accent"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            className={selectClass}
            value={strength}
            onChange={(e) =>
              setStrength(e.target.value as "" | StrengthLabel)
            }
            aria-label="Filter by strength"
          >
            {STRENGTH_OPTS.map((o) => (
              <option key={o.key || "any-s"} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            className={selectClass}
            value={risk}
            onChange={(e) => setRisk(e.target.value as "" | RiskLevel)}
            aria-label="Filter by risk"
          >
            {RISK_OPTS.map((o) => (
              <option key={o.key || "any-r"} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            className={selectClass}
            value={segment}
            onChange={(e) => setSegment(e.target.value)}
            aria-label="Filter by segment"
          >
            {SEGMENT_OPTS.map((o) => (
              <option key={o.key || "any-seg"} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            className={selectClass}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Filter by status"
          >
            {STATUS_OPTS.map((o) => (
              <option key={o.key || "any-st"} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            className={selectClass}
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            aria-label="Sort by"
          >
            {SORT_OPTS.map((o) => (
              <option key={o.key} value={o.key}>
                Sort: {o.label}
              </option>
            ))}
          </select>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-bg-secondary px-3 py-2 text-sm text-text-secondary">
            <input
              type="checkbox"
              checked={redFlagsOnly}
              onChange={(e) => setRedFlagsOnly(e.target.checked)}
              className="accent-accent"
            />
            Red flags only
          </label>
        </div>
      </div>

      {filter === "lvx" && items.length === 0 && !loading && (
        <div className="rounded-xl border border-border bg-bg-secondary p-4 text-sm text-text-secondary">
          <p className="font-medium text-text-primary">LVX via Cursor MCP</p>
          <p className="mt-1">
            Enable <span className="font-mono text-xs">lvx-ventures</span> in
            Customize → MCPs, sign in, then ask the agent to sync deals here.
          </p>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-text-tertiary">
          <Loader2 className="h-5 w-5 animate-spin" />
          Loading…
        </div>
      ) : error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {error}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-border bg-bg-secondary p-10 text-center text-sm text-text-secondary">
          No rows match these filters. Try clearing filters or click Refresh.
        </div>
      ) : (
        <>
          <div className="space-y-3 md:hidden">
            {items.map((row) => (
              <article
                key={row.id}
                className="rounded-xl border border-border bg-bg-secondary p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-text-primary">
                      {row.name}
                    </p>
                    {opportunityDates(row) ? (
                      <p className="mt-1 text-xs leading-snug text-text-secondary">
                        {opportunityDates(row)}
                      </p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <span
                        className={cn(
                          "rounded-md px-2 py-0.5 text-[11px] font-medium uppercase",
                          kindClass(row.kind)
                        )}
                      >
                        {row.kind}
                      </span>
                      <span
                        className={cn(
                          "rounded-md px-2 py-0.5 text-[11px] font-medium",
                          strengthClass(row.strength.label)
                        )}
                      >
                        {row.strength.label} {row.strength.score}
                      </span>
                      <span
                        className={cn(
                          "rounded-md px-2 py-0.5 text-[11px]",
                          riskClass(row.riskLevel)
                        )}
                      >
                        {row.riskLevel} risk
                      </span>
                    </div>
                  </div>
                  <a
                    href={row.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 text-text-tertiary hover:text-accent"
                    aria-label="Open source"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </div>

                {row.redFlags.length > 0 && (
                  <div className="mt-3 flex gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{row.redFlags.join(" · ")}</span>
                  </div>
                )}

                <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-xs text-text-tertiary">
                      {row.kind === "ipo" ? "High price" : "Price"}
                    </p>
                    <p className="font-medium text-text-primary">
                      {fmtDisplayPrice(row)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-text-tertiary">GMP</p>
                    <p className="font-medium text-text-primary">
                      {fmtGmp(row)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-text-tertiary">
                      Rec · Confidence
                    </p>
                    <p className="font-medium text-text-primary">
                      {row.recommendation} · {row.dataConfidence}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-text-tertiary">Min · Horizon</p>
                    <p className="font-medium text-text-primary">
                      {fmtMoney(row.minInvestmentEstimate)} ·{" "}
                      {row.investmentHorizon}
                    </p>
                  </div>
                  {row.kind === "ipo" && (
                    <>
                      <div>
                        <p className="text-xs text-text-tertiary">Listing score</p>
                        <p className="font-medium text-text-primary">
                          {fmtNum(row.listingGainScore, 0)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-text-tertiary">
                          Long-term score
                        </p>
                        <p className="font-medium text-text-primary">
                          {fmtNum(row.longTermScore, 0)}
                        </p>
                      </div>
                    </>
                  )}
                  <div>
                    <p className="text-xs text-text-tertiary">Invested</p>
                    <p className="font-medium text-text-primary">
                      {fmtMoney(row.paper?.invested)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-text-tertiary">% P&amp;L</p>
                    <p className={cn("font-medium", pnlClass(row.paper?.pnlPct))}>
                      {fmtPnl(row.paper?.pnlPct)}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!!buyingId || !!sellingId || !!row.paper}
                    onClick={() => void paperBuy(row)}
                    className="rounded-lg border border-border bg-bg-tertiary px-3 py-1.5 text-xs font-medium text-text-primary disabled:opacity-50"
                  >
                    {buyingId === row.id ? (
                      <span className="inline-flex items-center gap-1">
                        <Loader2 className="h-3 w-3 animate-spin" /> Buying…
                      </span>
                    ) : row.paper ? (
                      "Paper held"
                    ) : (
                      "Paper buy"
                    )}
                  </button>
                  {row.paper ? (
                    <button
                      type="button"
                      disabled={!!buyingId || !!sellingId}
                      onClick={() => void paperSell(row)}
                      className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-text-secondary disabled:opacity-50"
                    >
                      {sellingId === row.id ? "Clearing…" : "Clear"}
                    </button>
                  ) : null}
                </div>
                {(row.cautionNotes?.length || 0) > 0 && (
                  <p className="mt-2 text-xs text-amber-800">
                    {row.cautionNotes.join(" · ")}
                  </p>
                )}
                <p className="mt-3 text-sm leading-relaxed text-text-secondary">
                  {row.strength.reasons.join(" · ")}
                </p>
                <p className="mt-1 text-[11px] text-text-tertiary">
                  {row.sourceName}
                  {row.fetchedAt
                    ? ` · ${formatDateTimeCompactIST(row.fetchedAt)} IST`
                    : ""}
                </p>
              </article>
            ))}
          </div>

          <div className="hidden overflow-hidden rounded-xl border border-border bg-bg-secondary md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-bg-tertiary/60 text-xs font-medium uppercase tracking-wide text-text-tertiary">
                <tr>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-3 py-3">Score</th>
                  <th className="px-3 py-3">Price</th>
                  <th className="px-3 py-3">Lot / size</th>
                  <th className="px-3 py-3">GMP</th>
                  <th className="px-3 py-3">Invested</th>
                  <th className="px-3 py-3">% P&amp;L</th>
                  <th className="px-3 py-3">Buy</th>
                  <th className="px-4 py-3">Why</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-border last:border-0 hover:bg-bg-hover/50"
                  >
                    <td className="px-4 py-3 align-top">
                      <div className="min-w-0">
                        <a
                          href={row.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-text-primary hover:text-accent"
                        >
                          {row.name}
                        </a>
                        {opportunityDates(row) ? (
                          <p className="mt-1 text-xs leading-snug text-text-secondary">
                            {opportunityDates(row)}
                          </p>
                        ) : null}
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              "rounded px-1.5 py-0.5 text-[10px] font-medium uppercase",
                              kindClass(row.kind)
                            )}
                          >
                            {row.kind}
                          </span>
                          <span className="text-xs text-text-tertiary">
                            {[row.segment, row.status, row.dataConfidence]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </div>
                        {row.redFlags.length > 0 && (
                          <p className="mt-1 flex items-start gap-1 text-xs text-rose-700">
                            <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0" />
                            {row.redFlags[0]}
                          </p>
                        )}
                        {(row.cautionNotes?.length || 0) > 0 && (
                          <p className="mt-1 text-xs text-amber-800">
                            {row.cautionNotes[0]}
                          </p>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 align-top">
                      <span
                        className={cn(
                          "inline-block rounded-md px-2 py-0.5 text-xs font-semibold",
                          strengthClass(row.strength.label)
                        )}
                      >
                        {row.strength.label} {row.strength.score}
                      </span>
                      <p className="mt-1 text-[11px] text-text-tertiary">
                        {row.riskLevel} · {row.recommendation}
                        {row.kind === "ipo"
                          ? ` · L/LT ${fmtNum(row.listingGainScore, 0)}/${fmtNum(row.longTermScore, 0)}`
                          : ""}
                      </p>
                    </td>
                    <td className="px-3 py-3 align-top font-medium text-text-primary">
                      {fmtDisplayPrice(row)}
                      {row.kind === "ipo" &&
                      row.priceHigh != null &&
                      row.priceLow != null &&
                      row.priceLow !== row.priceHigh ? (
                        <p className="text-[11px] font-normal text-text-tertiary">
                          Band ₹{row.priceLow.toLocaleString("en-IN")}–
                          {row.priceHigh.toLocaleString("en-IN")}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 align-top text-xs text-text-secondary">
                      {fmtLotIssue(row)}
                    </td>
                    <td className="px-3 py-3 align-top font-medium text-text-primary">
                      {fmtGmp(row)}
                    </td>
                    <td className="px-3 py-3 align-top text-text-primary">
                      {row.paper ? (
                        <div>
                          <p className="font-medium">
                            {fmtMoney(row.paper.invested)}
                          </p>
                          <p className="text-[11px] text-text-tertiary">
                            {row.paper.qty} @ ₹{fmtNum(row.paper.buyPrice, 0)}
                          </p>
                        </div>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td
                      className={cn(
                        "px-3 py-3 align-top",
                        pnlClass(row.paper?.pnlPct)
                      )}
                    >
                      {row.paper ? (
                        <div>
                          <p>{fmtPnl(row.paper.pnlPct)}</p>
                          <p className="text-[11px] font-normal text-text-tertiary">
                            LTP {fmtMoney(row.paper.ltp)}
                            {row.paper.markSource
                              ? ` · ${row.paper.markSource}`
                              : ""}
                          </p>
                        </div>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-3 align-top">
                      <div className="flex flex-col gap-1">
                        <button
                          type="button"
                          disabled={!!buyingId || !!sellingId || !!row.paper}
                          onClick={() => void paperBuy(row)}
                          className="rounded-md border border-border bg-bg-tertiary px-2.5 py-1 text-xs font-medium text-text-primary hover:bg-bg-hover disabled:cursor-default disabled:opacity-50"
                        >
                          {buyingId === row.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : row.paper ? (
                            "Held"
                          ) : (
                            "Buy"
                          )}
                        </button>
                        {row.paper ? (
                          <button
                            type="button"
                            disabled={!!buyingId || !!sellingId}
                            onClick={() => void paperSell(row)}
                            className="rounded-md border border-border px-2.5 py-1 text-xs text-text-secondary disabled:opacity-50"
                          >
                            {sellingId === row.id ? "…" : "Clear"}
                          </button>
                        ) : null}
                      </div>
                    </td>
                    <td className="max-w-xs px-4 py-3 align-top leading-relaxed text-text-secondary">
                      <p>{row.strength.reasons.slice(0, 3).join(" · ")}</p>
                      <p className="mt-1 text-[11px] text-text-tertiary">
                        {row.sourceName}
                        {row.fetchedAt
                          ? ` · ${formatDateTimeCompactIST(row.fetchedAt)}`
                          : ""}
                      </p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-text-tertiary">
            GMP is unofficial and may lag. Bonds / REIT / InvIT / rights / buyback
            filters are ready with scoring; rows appear when a source publishes
            them (NSE InvIT/REIT issues are picked up on Refresh). Governance
            watchlist entries (e.g. Polymatech) force Avoid.
          </p>
        </>
      )}
    </div>
  );
}
