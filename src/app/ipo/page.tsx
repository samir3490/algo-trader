"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Building2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { zerodhaFetch } from "@/lib/zerodha/client-fetch";
import { cn, formatDateTimeCompactIST } from "@/lib/utils";
import type {
  PrivateMarketKind,
  ScoredPrivateMarketItem,
  StrengthLabel,
} from "@/lib/private-markets/types";

type FilterKey = "all" | PrivateMarketKind;

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "ipo", label: "IPO" },
  { key: "unlisted", label: "Unlisted" },
  { key: "lvx", label: "LVX" },
];

function strengthClass(label: StrengthLabel): string {
  if (label === "Strong") return "bg-emerald-50 text-emerald-800 border border-emerald-200";
  if (label === "Watch") return "bg-amber-50 text-amber-900 border border-amber-200";
  return "bg-rose-50 text-rose-800 border border-rose-200";
}

function kindClass(kind: string): string {
  if (kind === "ipo") return "bg-sky-50 text-sky-800 border border-sky-200";
  if (kind === "unlisted") return "bg-violet-50 text-violet-800 border border-violet-200";
  return "bg-fuchsia-50 text-fuchsia-800 border border-fuchsia-200";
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

export default function IpoPage() {
  const { user } = useAuth();
  const [filter, setFilter] = useState<FilterKey>("all");
  const [q, setQ] = useState("");
  const [items, setItems] = useState<ScoredPrivateMarketItem[]>([]);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filter !== "all") params.set("kind", filter);
      if (q.trim()) params.set("q", q.trim());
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
  }, [user, filter, q]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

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
          <p className="mt-1 max-w-xl text-sm text-text-secondary">
            Research only — GMP, demand, and fundamentals. Not investment advice.
          </p>
          <p className="mt-1 text-xs text-text-tertiary">
            {fetchedAt ? `Updated ${formatDateTimeCompactIST(fetchedAt)} IST` : ""}
            {sources.length ? ` · ${sources.join(", ")}` : ""}
            {errors[0] ? ` · ${errors[0]}` : ""}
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
          No rows yet. Click Refresh to load data.
        </div>
      ) : (
        <>
          {/* Mobile: simple cards */}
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
                <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-xs text-text-tertiary">Price</p>
                    <p className="font-medium text-text-primary">
                      {row.priceText || "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-text-tertiary">GMP</p>
                    <p className="font-medium text-text-primary">{fmtGmp(row)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-text-tertiary">Sub · P/E · ROE</p>
                    <p className="font-medium text-text-primary">
                      {row.subscriptionTimes != null
                        ? `${fmtNum(row.subscriptionTimes)}x`
                        : "—"}
                      {" · "}
                      {fmtNum(row.pe)}
                      {" · "}
                      {row.roe != null ? `${fmtNum(row.roe)}%` : "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-text-tertiary">Window</p>
                    <p className="font-medium text-text-primary">
                      {[row.openDate, row.closeDate].filter(Boolean).join(" → ") ||
                        "—"}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-text-secondary">
                  {row.strength.reasons.join(" · ")}
                </p>
              </article>
            ))}
          </div>

          {/* Desktop: lean table */}
          <div className="hidden overflow-hidden rounded-xl border border-border bg-bg-secondary md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-bg-tertiary/60 text-xs font-medium uppercase tracking-wide text-text-tertiary">
                <tr>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-3 py-3">Score</th>
                  <th className="px-3 py-3">Price</th>
                  <th className="px-3 py-3">GMP</th>
                  <th className="px-3 py-3">Sub</th>
                  <th className="px-3 py-3">P/E</th>
                  <th className="px-3 py-3">ROE</th>
                  <th className="px-4 py-3">Why it scored</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-border last:border-0 hover:bg-bg-hover/50"
                  >
                    <td className="px-4 py-3 align-top">
                      <div className="flex items-start gap-2">
                        <div className="min-w-0">
                          <a
                            href={row.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="font-semibold text-text-primary hover:text-accent"
                          >
                            {row.name}
                          </a>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                "rounded px-1.5 py-0.5 text-[10px] font-medium uppercase",
                                kindClass(row.kind)
                              )}
                            >
                              {row.kind}
                            </span>
                            {(row.segment || row.status) && (
                              <span className="text-xs text-text-tertiary">
                                {[row.segment, row.status].filter(Boolean).join(" · ")}
                              </span>
                            )}
                          </div>
                        </div>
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
                    </td>
                    <td className="px-3 py-3 align-top font-medium text-text-primary">
                      {row.priceText || "—"}
                    </td>
                    <td className="px-3 py-3 align-top font-medium text-text-primary">
                      {fmtGmp(row)}
                    </td>
                    <td className="px-3 py-3 align-top text-text-primary">
                      {row.subscriptionTimes != null
                        ? `${fmtNum(row.subscriptionTimes)}x`
                        : "—"}
                    </td>
                    <td className="px-3 py-3 align-top text-text-primary">
                      {fmtNum(row.pe)}
                    </td>
                    <td className="px-3 py-3 align-top text-text-primary">
                      {row.roe != null ? `${fmtNum(row.roe)}%` : "—"}
                    </td>
                    <td className="max-w-xs px-4 py-3 align-top text-text-secondary leading-relaxed">
                      {row.strength.reasons.slice(0, 3).join(" · ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
