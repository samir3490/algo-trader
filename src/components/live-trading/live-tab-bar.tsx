"use client";

import { cn } from "@/lib/utils";

export type LiveTradingTab =
  | "holdings"
  | "positions"
  | "strategies"
  | "trades"
  | "health";

interface LiveTabBarProps {
  active: LiveTradingTab;
  onChange: (tab: LiveTradingTab) => void;
  counts: {
    holdings: number;
    positions: number;
    trades: number;
    strategies: number;
  };
}

const TABS: {
  id: LiveTradingTab;
  label: string;
  shortLabel: string;
  countKey?: keyof LiveTabBarProps["counts"];
}[] = [
  { id: "holdings", label: "Holdings", shortLabel: "Holdings", countKey: "holdings" },
  { id: "positions", label: "Positions", shortLabel: "Positions", countKey: "positions" },
  {
    id: "strategies",
    label: "Strategies Performance",
    shortLabel: "Strategies",
    countKey: "strategies",
  },
  { id: "trades", label: "Trades", shortLabel: "Trades", countKey: "trades" },
  { id: "health", label: "Health", shortLabel: "Health" },
];

export default function LiveTabBar({ active, onChange, counts }: LiveTabBarProps) {
  return (
    <nav
      className="sticky top-0 z-20 -mx-4 px-4 py-2 mb-4 bg-bg-primary/95 backdrop-blur-sm border-b border-emerald-200/60 md:static md:mx-0 md:px-0 md:py-0 md:mb-6 md:border-0 md:bg-transparent md:backdrop-blur-none"
      aria-label="Live trading sections"
    >
      <div
        className="grid grid-cols-2 gap-1.5 xs:grid-cols-3 sm:grid-cols-3 md:flex md:flex-wrap md:gap-1.5"
        role="tablist"
      >
        {TABS.map((tab) => {
          const count = tab.countKey ? counts[tab.countKey] : undefined;
          const isActive = active === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(tab.id)}
              className={cn(
                "inline-flex min-w-0 items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-medium transition-colors sm:text-sm md:shrink-0 md:justify-start md:gap-1.5 md:px-3.5",
                isActive
                  ? "bg-emerald-100 text-emerald-950 ring-1 ring-emerald-400/50"
                  : "bg-bg-secondary text-text-secondary hover:bg-bg-tertiary hover:text-text-primary"
              )}
            >
              <span className="truncate md:hidden">{tab.shortLabel}</span>
              <span className="hidden md:inline">{tab.label}</span>
              {count != null && count > 0 && (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums shrink-0",
                    isActive
                      ? "bg-emerald-200 text-emerald-950"
                      : "bg-bg-tertiary text-text-tertiary"
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
