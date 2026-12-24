"use client";

import { usePathname } from "next/navigation";
import { isMarketOpen, getMarketStatus } from "@/lib/utils";
import { useAuth } from "@/lib/auth-context";
import ThemeSelect from "@/components/layout/theme-select";
import { cn } from "@/lib/utils";

const titles: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/paper-trading": "Paper Trading",
  "/live-trading": "Live Trading",
  "/ipo": "IPO",
  "/strategies": "Strategies",
  "/analytics": "Analytics",
  "/orders": "Orders",
  "/settings": "Settings",
};

function pageTitle(pathname: string): string {
  const match = Object.keys(titles).find(
    (href) => pathname === href || pathname.startsWith(href + "/")
  );
  return match ? titles[match] : "AlgoTrader";
}

function modeLabel(pathname: string): { label: string; tone: "paper" | "live" | "neutral" } {
  if (pathname.startsWith("/live-trading")) {
    return { label: "Live · real money", tone: "live" };
  }
  if (pathname.startsWith("/paper-trading")) {
    return { label: "Paper · simulated", tone: "paper" };
  }
  if (pathname.startsWith("/dashboard")) {
    return { label: "Paper and live books", tone: "neutral" };
  }
  return { label: "Workspace", tone: "neutral" };
}

export default function TopBar() {
  const pathname = usePathname();
  const marketOpen = isMarketOpen();
  const marketStatus = getMarketStatus();
  const { user } = useAuth();
  const mode = modeLabel(pathname);

  return (
    <header className="sticky top-0 z-30 hidden border-b border-border bg-bg-secondary/95 backdrop-blur md:block">
      <div className="flex min-h-14 items-center gap-4 px-5">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-text-primary">
            {pageTitle(pathname)}
          </p>
          <p className="truncate text-[11px] text-text-tertiary">
            AlgoTrader · Agrasen Technologies
          </p>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-semibold",
              marketOpen
                ? "border-profit/30 bg-profit-muted text-profit"
                : "border-border bg-bg-tertiary text-text-secondary"
            )}
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                marketOpen ? "bg-profit" : "bg-text-tertiary"
              )}
            />
            {marketOpen ? "NSE session open" : marketStatus || "NSE session closed"}
          </span>

          <span
            className={cn(
              "rounded-md border px-2 py-1 text-[11px] font-semibold",
              mode.tone === "paper" &&
                "border-mode-paper-border bg-mode-paper-muted text-mode-paper-fg",
              mode.tone === "live" &&
                "border-mode-live-border bg-mode-live-muted text-mode-live-fg",
              mode.tone === "neutral" &&
                "border-border bg-bg-tertiary text-text-secondary"
            )}
          >
            {mode.label}
          </span>

          <span className="hidden rounded-md border border-border bg-bg-tertiary px-2 py-1 text-[11px] text-text-secondary lg:inline">
            Quotes may be delayed
          </span>

          <ThemeSelect />

          {user && (
            <div className="flex items-center gap-2 border-l border-border pl-3">
              {user.photoURL ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={user.photoURL}
                  alt=""
                  className="h-7 w-7 rounded-full"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-accent-muted text-xs font-semibold text-accent">
                  {user.displayName?.[0] || "U"}
                </div>
              )}
              <span className="hidden max-w-[140px] truncate text-xs text-text-secondary xl:inline">
                {user.displayName || "Signed in"}
              </span>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
