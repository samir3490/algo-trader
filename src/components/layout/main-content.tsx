"use client";

import { useAppStore } from "@/lib/store";
import { Menu } from "lucide-react";
import { cn } from "@/lib/utils";
import BrandLogo from "@/components/brand/brand-logo";
import TopBar from "@/components/layout/top-bar";
import ThemeSelect from "@/components/layout/theme-select";

export default function MainContent({ children }: { children: React.ReactNode }) {
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const setMobileMenuOpen = useAppStore((s) => s.setMobileMenuOpen);

  return (
    <div className="flex min-h-screen flex-1 flex-col">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border bg-bg-secondary px-3 py-2 md:hidden">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-text-secondary hover:bg-bg-hover hover:text-text-primary"
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" />
        </button>
        <BrandLogo variant="compact" showProduct className="min-w-0 flex-1" />
        <ThemeSelect compact />
      </header>

      <div
        className={cn(
          "flex min-h-screen flex-1 flex-col transition-[margin] duration-200",
          sidebarOpen ? "md:ml-60" : "md:ml-[72px]"
        )}
      >
        <TopBar />
        <main className="main-safe-bottom flex-1 overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
