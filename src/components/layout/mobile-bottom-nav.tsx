"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  FlaskConical,
  Radio,
  BrainCircuit,
  MoreHorizontal,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/lib/store";

const items = [
  { href: "/dashboard", label: "Home", icon: LayoutDashboard },
  { href: "/paper-trading", label: "Paper", icon: FlaskConical },
  { href: "/live-trading", label: "Live", icon: Radio },
  { href: "/strategies", label: "Strategies", icon: BrainCircuit },
];

export default function MobileBottomNav() {
  const pathname = usePathname();
  const setMobileMenuOpen = useAppStore((s) => s.setMobileMenuOpen);
  const moreActive = ["/orders", "/analytics", "/ipo", "/settings"].some(
    (href) => pathname === href || pathname.startsWith(href + "/")
  );

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-border bg-bg-secondary md:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      aria-label="Main navigation"
    >
      <div className="flex items-stretch">
        {items.map((item) => {
          const isActive =
            pathname === item.href || pathname.startsWith(item.href + "/");
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-medium",
                isActive ? "text-accent" : "text-text-tertiary"
              )}
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className={cn(
            "flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-medium",
            moreActive ? "text-accent" : "text-text-tertiary"
          )}
          aria-label="More"
        >
          <MoreHorizontal className="h-5 w-5" />
          <span>More</span>
        </button>
      </div>
    </nav>
  );
}
