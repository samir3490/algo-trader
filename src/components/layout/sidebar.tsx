"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/lib/store";
import {
  LayoutDashboard,
  FlaskConical,
  BrainCircuit,
  BarChart3,
  Radio,
  ClipboardList,
  Building2,
  Settings,
  ChevronLeft,
  ChevronRight,
  LogOut,
  X,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useEffect } from "react";
import BrandLogo from "@/components/brand/brand-logo";

const navItems = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/paper-trading", label: "Paper Trading", icon: FlaskConical },
  { href: "/live-trading", label: "Live Trading", icon: Radio },
  { href: "/strategies", label: "Strategies", icon: BrainCircuit },
  { href: "/orders", label: "Orders", icon: ClipboardList },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/ipo", label: "IPO", icon: Building2 },
  { href: "/settings", label: "Settings", icon: Settings },
];

export default function Sidebar() {
  const pathname = usePathname();
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen);
  const mobileMenuOpen = useAppStore((s) => s.mobileMenuOpen);
  const setMobileMenuOpen = useAppStore((s) => s.setMobileMenuOpen);
  const collapsed = !sidebarOpen;
  const { user, logout } = useAuth();

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname, setMobileMenuOpen]);

  useEffect(() => {
    if (mobileMenuOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileMenuOpen]);

  const sidebarContent = (isMobile: boolean) => (
    <>
      <div className="flex min-h-14 items-center gap-2 border-b border-border px-3 py-3">
        <BrandLogo
          showProduct={isMobile || !collapsed}
          collapsed={!isMobile && collapsed}
          variant={!isMobile && collapsed ? "compact" : "sidebar"}
          className="min-w-0 flex-1"
        />
        {isMobile && (
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="ml-auto rounded-md p-2 text-text-tertiary hover:bg-bg-hover hover:text-text-primary"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <nav className="mt-3 flex flex-1 flex-col gap-0.5 px-2" aria-label="Primary">
        {navItems.map((item) => {
          const isActive =
            pathname === item.href || pathname.startsWith(item.href + "/");
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              title={item.label}
              className={cn(
                "group flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors",
                isActive
                  ? "bg-accent-muted text-text-primary"
                  : "text-text-secondary hover:bg-bg-hover hover:text-text-primary"
              )}
            >
              <Icon
                className={cn(
                  "h-4 w-4 shrink-0",
                  isActive ? "text-accent" : "text-text-tertiary"
                )}
              />
              {(isMobile || !collapsed) && <span>{item.label}</span>}
            </Link>
          );
        })}
      </nav>

      {user && (
        <div className="border-t border-border px-2 py-3">
          <div
            className={cn(
              "flex items-center gap-3 rounded-md px-2 py-2",
              !isMobile && collapsed ? "justify-center" : ""
            )}
          >
            {user.photoURL ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={user.photoURL}
                alt=""
                className="h-7 w-7 shrink-0 rounded-full"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-muted text-xs font-semibold text-accent">
                {user.displayName?.[0] || "U"}
              </div>
            )}
            {(isMobile || !collapsed) && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-text-primary">
                  {user.displayName || "User"}
                </p>
              </div>
            )}
            {(isMobile || !collapsed) && (
              <button
                type="button"
                onClick={logout}
                className="rounded-md p-2 text-text-tertiary hover:text-loss"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {!isMobile && (
        <div className="border-t border-border px-2 py-2">
          <button
            type="button"
            onClick={() => setSidebarOpen(collapsed)}
            className="flex min-h-10 w-full items-center justify-center rounded-md text-text-tertiary hover:bg-bg-hover hover:text-text-secondary"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>
      )}
    </>
  );

  return (
    <>
      <aside
        className={cn(
          "fixed left-0 top-0 z-40 hidden h-screen flex-col border-r border-border bg-bg-secondary transition-[width] duration-200 md:flex",
          collapsed ? "w-[72px]" : "w-60"
        )}
      >
        {sidebarContent(false)}
      </aside>

      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 md:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <aside
        className={cn(
          "fixed left-0 top-0 z-50 flex h-screen w-72 flex-col border-r border-border bg-bg-secondary transition-transform duration-200 md:hidden",
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full"
        )}
        aria-hidden={!mobileMenuOpen}
      >
        {sidebarContent(true)}
      </aside>
    </>
  );
}
