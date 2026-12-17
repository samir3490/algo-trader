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
  if (label === "Strong")
    return "bg-emerald-950/40 text-emerald-300 ring-1 ring-emerald-700/50";
  if (label === "Watch")
    return "bg-amber-950/35 text-amber-200 ring-1 ring-amber-700/40";
  return "bg-rose-950/35 text-rose-200 ring-1 ring-rose-800/40";
}

function kindClass(kind: string): string {
  if (kind === "ipo")
    return "bg-slate-800 text-sky-200 ring-1 ring-sky-800/60";
  if (kind === "unlisted")
    return "bg-slate-800 text-violet-200 ring-1 ring-violet-800/60";
  return "bg-slate-800 text-fuchsia-200 ring-1 ring-fuchsia-800/60";
}

function fmtNum(n?: number, digits = 1): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return n.toFixed(digits);
}

function fmtCr(n?: number): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })} Cr`;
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
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-slate-100">
            <Building2 className="h-6 w-6 text-amber-400/90" />
            <h1 className="text-xl font-semibold tracking-tight text-slate-50">
              IPO &amp; Private Markets
            </h1>
          </div>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
            Research-only. IPOs with GMP/P/E from InvestorGain + NSE demand;
            unlisted with ROE/P/B/PAT from UnlistedZone. GMP is unofficial — not advice.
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
              /* still reload */
            }
            await load();
          }}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800 hover:text-slate-50"
        >
          {refreshing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          Refresh data
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
        {fetchedAt && (
          <span>Updated {formatDateTimeCompactIST(fetchedAt)} IST</span>
        )}
        {sources.length > 0 && <span>Sources: {sources.join(", ")}</span>}
        {errors.length > 0 && (
          <span className="text-amber-400/90">{errors[0]}</span>
        )}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                filter === f.key
                  ? "bg-slate-100 text-slate-900"
                  : "bg-slate-900 text-slate-400 ring-1 ring-slate-700 hover:bg-slate-800 hover:text-slate-200"
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name / symbol…"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-sm text-slate-200 placeholder:text-slate-600 focus:border-slate-500 focus:outline-none"
          />
        </div>
      </div>

      {filter === "lvx" && items.length === 0 && !loading && (
        <div className="rounded-xl border border-slate-700 bg-slate-900/80 p-4 text-sm text-slate-400">
          <p className="font-medium text-slate-200">Connect LVX in Cursor</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>
              Enable <code className="text-slate-300">lvx-ventures</code> MCP and
              sign in
            </li>
            <li>Ask the agent to sync LVX deals to this page</li>
          </ol>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-20 text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin" />
          Loading opportunities…
        </div>
      ) : error ? (
        <div className="rounded-xl border border-rose-900/60 bg-rose-950/40 p-4 text-sm text-rose-200">
          {error}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-700 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
          No rows yet. Click Refresh data to pull InvestorGain + NSE + UnlistedZone.
        </div>
      ) : (
        <>
          <div className="space-y-3 md:hidden">
            {items.map((row) => (
              <article
                key={row.id}
                className="rounded-xl border border-slate-800 bg-slate-900/70 p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium text-slate-100">{row.name}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[10px] uppercase",
                          kindClass(row.kind)
                        )}
                      >
                        {row.kind}
                      </span>
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[10px]",
                          strengthClass(row.strength.label)
                        )}
                      >
                        {row.strength.label} · {row.strength.score}
                      </span>
                    </div>
                  </div>
                  <a
                    href={row.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-slate-500 hover:text-amber-300"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-slate-500">Price</dt>
                    <dd className="text-slate-200">{row.priceText || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">GMP</dt>
                    <dd className="text-slate-200">
                      {row.gmp != null
                        ? `₹${row.gmp}${row.gmpPct != null ? ` (${fmtNum(row.gmpPct)}%)` : ""}`
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">P/E · ROE</dt>
                    <dd className="text-slate-200">
                      {fmtNum(row.pe)} · {row.roe != null ? `${fmtNum(row.roe)}%` : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Sub / size</dt>
                    <dd className="text-slate-200">
                      {row.subscriptionTimes != null
                        ? `${fmtNum(row.subscriptionTimes)}x`
                        : "—"}{" "}
                      / {fmtCr(row.issueSizeCr)}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-slate-500">Signals</dt>
                    <dd className="text-slate-300">
                      {row.strength.reasons.join(" · ")}
                    </dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>

          <div className="hidden overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/40 md:block">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className="border-b border-slate-800 bg-slate-900 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Name</th>
                  <th className="px-3 py-2.5 font-medium">Type</th>
                  <th className="px-3 py-2.5 font-medium">Score</th>
                  <th className="px-3 py-2.5 font-medium">Price</th>
                  <th className="px-3 py-2.5 font-medium">GMP</th>
                  <th className="px-3 py-2.5 font-medium">Sub</th>
                  <th className="px-3 py-2.5 font-medium">P/E</th>
                  <th className="px-3 py-2.5 font-medium">ROE</th>
                  <th className="px-3 py-2.5 font-medium">P/B</th>
                  <th className="px-3 py-2.5 font-medium">Size / Lot</th>
                  <th className="px-3 py-2.5 font-medium">Window</th>
                  <th className="px-3 py-2.5 font-medium">Signals</th>
                  <th className="px-3 py-2.5 font-medium">Source</th>
                </tr>
              </thead>
              <tbody className="text-slate-300">
                {items.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-slate-800/80 hover:bg-slate-900/60"
                  >
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-slate-100">{row.name}</div>
                      <div className="text-xs text-slate-500">
                        {[row.symbol, row.segment, row.status]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[10px] uppercase",
                          kindClass(row.kind)
                        )}
                      >
                        {row.kind}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-xs font-medium",
                          strengthClass(row.strength.label)
                        )}
                      >
                        {row.strength.label} {row.strength.score}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-200">
                      {row.priceText || "—"}
                    </td>
                    <td className="px-3 py-2.5">
                      {row.gmp != null ? (
                        <div>
                          <div className="text-slate-100">₹{row.gmp}</div>
                          {row.gmpPct != null && (
                            <div className="text-xs text-slate-500">
                              {fmtNum(row.gmpPct)}%
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {row.subscriptionTimes != null
                        ? `${fmtNum(row.subscriptionTimes)}x`
                        : "—"}
                    </td>
                    <td className="px-3 py-2.5">{fmtNum(row.pe)}</td>
                    <td className="px-3 py-2.5">
                      {row.roe != null ? `${fmtNum(row.roe)}%` : "—"}
                    </td>
                    <td className="px-3 py-2.5">{fmtNum(row.pb)}</td>
                    <td className="px-3 py-2.5 text-xs">
                      <div>{fmtCr(row.issueSizeCr)}</div>
                      <div className="text-slate-500">
                        Lot {row.lotSize ?? "—"}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-500">
                      {[row.openDate, row.closeDate].filter(Boolean).join(" → ") ||
                        "—"}
                    </td>
                    <td className="max-w-[240px] px-3 py-2.5 text-xs leading-snug text-slate-400">
                      {row.strength.reasons.join(" · ")}
                    </td>
                    <td className="px-3 py-2.5">
                      <a
                        href={row.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-amber-300/90 hover:text-amber-200"
                      >
                        {row.sourceName}
                        <ExternalLink className="h-3 w-3" />
                      </a>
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
