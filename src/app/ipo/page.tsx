"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
  { key: "news", label: "News" },
];

function strengthClass(label: StrengthLabel): string {
  if (label === "Strong") return "bg-emerald-500/15 text-emerald-400";
  if (label === "Watch") return "bg-amber-500/15 text-amber-400";
  return "bg-rose-500/15 text-rose-400";
}

function kindClass(kind: string): string {
  if (kind === "ipo") return "bg-sky-500/15 text-sky-400";
  if (kind === "unlisted") return "bg-violet-500/15 text-violet-400";
  if (kind === "lvx") return "bg-fuchsia-500/15 text-fuchsia-400";
  return "bg-slate-500/15 text-slate-400";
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
      const res = await zerodhaFetch(
        user,
        `/api/ipo?${params.toString()}`
      );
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

  const counts = useMemo(() => {
    const c = { all: items.length, ipo: 0, unlisted: 0, lvx: 0, news: 0 };
    // When filtered, all = current list; for chip counts refetch would be needed —
    // show current list size on All and kind-specific when filtered.
    for (const i of items) {
      if (i.kind in c) (c as Record<string, number>)[i.kind] += 1;
    }
    return c;
  }, [items]);

  return (
    <div className="space-y-6 p-4 md:p-6 max-w-7xl mx-auto">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-text-primary">
            <Building2 className="h-6 w-6 text-accent" />
            <h1 className="text-xl font-semibold tracking-tight">IPO &amp; Private Markets</h1>
          </div>
          <p className="mt-1 text-sm text-text-secondary max-w-2xl">
            Research-only view of IPOs (NSE), unlisted indicative quotes (UnlistedZone),
            LVX deals (via Cursor MCP sync), and INC42 context. Not advice — no apply or invest from this app.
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
              /* still reload cache */
            }
            await load();
          }}
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-bg-secondary px-3 py-2 text-sm text-text-primary hover:bg-bg-hover"
        >
          {refreshing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          Refresh data
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs text-text-tertiary">
        {fetchedAt && (
          <span>Updated {formatDateTimeCompactIST(fetchedAt)} IST</span>
        )}
        {sources.length > 0 && (
          <span>· Sources: {sources.join(", ")}</span>
        )}
        {errors.length > 0 && (
          <span className="text-amber-400">· {errors[0]}</span>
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
                "rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                filter === f.key
                  ? "bg-accent text-white"
                  : "bg-bg-secondary text-text-secondary hover:bg-bg-hover"
              )}
            >
              {f.label}
              {filter === f.key || f.key === "all"
                ? ` (${f.key === "all" ? counts.all : counts[f.key as keyof typeof counts] || 0})`
                : ""}
            </button>
          ))}
        </div>
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name / symbol…"
            className="w-full rounded-lg border border-border bg-bg-primary py-2 pl-9 pr-3 text-sm text-text-primary placeholder:text-text-tertiary focus:border-accent focus:outline-none"
          />
        </div>
      </div>

      {filter === "lvx" && items.length === 0 && !loading && (
        <div className="rounded-xl border border-border bg-bg-secondary p-4 text-sm text-text-secondary">
          <p className="font-medium text-text-primary">Connect LVX in Cursor</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>
              Ensure <code className="text-xs">.cursor/mcp.json</code> has{" "}
              <code className="text-xs">lvx-ventures</code> →{" "}
              <code className="text-xs">https://api.lvxventures.com/mcp/mcp</code>
            </li>
            <li>Customize → MCPs → enable LVX → sign in once</li>
            <li>
              Ask the agent to list LVX deals and sync them to this page (daily is enough)
            </li>
          </ol>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-20 text-text-tertiary">
          <Loader2 className="h-5 w-5 animate-spin" />
          Loading opportunities…
        </div>
      ) : error ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-300">
          {error}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-border bg-bg-secondary p-8 text-center text-sm text-text-secondary">
          No rows yet. Daily cron fills NSE / UnlistedZone / INC42; LVX needs MCP sync.
        </div>
      ) : (
        <>
          {/* Mobile cards */}
          <div className="space-y-3 md:hidden">
            {items.map((row) => (
              <article
                key={row.id}
                className="rounded-xl border border-border bg-bg-secondary p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium text-text-primary">{row.name}</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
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
                    className="text-text-tertiary hover:text-accent"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-text-secondary">
                  <div>
                    <dt className="text-text-tertiary">Price</dt>
                    <dd>{row.priceText || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-text-tertiary">Sub / stage</dt>
                    <dd>
                      {row.subscriptionTimes != null
                        ? `${row.subscriptionTimes.toFixed(2)}x`
                        : row.stage || "—"}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-text-tertiary">Why</dt>
                    <dd>{row.strength.reasons.slice(0, 2).join(" · ")}</dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>

          {/* Desktop table */}
          <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="border-b border-border bg-bg-secondary text-xs uppercase text-text-tertiary">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Name</th>
                  <th className="px-3 py-2.5 font-medium">Type</th>
                  <th className="px-3 py-2.5 font-medium">Score</th>
                  <th className="px-3 py-2.5 font-medium">Price</th>
                  <th className="px-3 py-2.5 font-medium">Demand / stage</th>
                  <th className="px-3 py-2.5 font-medium">Window</th>
                  <th className="px-3 py-2.5 font-medium">Source</th>
                  <th className="px-3 py-2.5 font-medium">Signals</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-border/60 hover:bg-bg-hover/50"
                  >
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-text-primary">
                        {row.name}
                      </div>
                      {row.symbol && (
                        <div className="text-xs text-text-tertiary">
                          {row.symbol}
                          {row.segment ? ` · ${row.segment}` : ""}
                        </div>
                      )}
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
                    <td className="px-3 py-2.5 text-text-secondary">
                      {row.priceText || "—"}
                      {row.gmp != null && (
                        <div className="text-xs text-text-tertiary">
                          GMP ₹{row.gmp}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-text-secondary">
                      {row.subscriptionTimes != null
                        ? `${row.subscriptionTimes.toFixed(2)}x`
                        : row.stage || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-text-tertiary">
                      {[row.openDate, row.closeDate].filter(Boolean).join(" → ") ||
                        "—"}
                    </td>
                    <td className="px-3 py-2.5">
                      <a
                        href={row.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-accent hover:underline"
                      >
                        {row.sourceName}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </td>
                    <td className="max-w-[220px] px-3 py-2.5 text-xs text-text-tertiary">
                      {row.strength.reasons.slice(0, 2).join(" · ")}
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
