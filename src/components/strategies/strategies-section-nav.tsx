"use client";

import { BrainCircuit, ScrollText, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

export type StrategiesSection = "configure" | "active" | "audit";

const SECTIONS: {
  id: StrategiesSection;
  label: string;
  shortLabel: string;
  icon: typeof BrainCircuit;
  description: string;
}[] = [
  {
    id: "configure",
    label: "Last scan",
    shortLabel: "Scan",
    icon: BrainCircuit,
    description: "Scan tiles and share lists",
  },
  {
    id: "active",
    label: "Active strategies",
    shortLabel: "Active",
    icon: Zap,
    description: "Running list and controls",
  },
  {
    id: "audit",
    label: "System audit",
    shortLabel: "Audit",
    icon: ScrollText,
    description: "Server logs and events",
  },
];

type Props = {
  active: StrategiesSection;
  onChange: (section: StrategiesSection) => void;
  activeCount?: number;
  runningCount?: number;
};

export default function StrategiesSectionNav({
  active,
  onChange,
  activeCount = 0,
  runningCount = 0,
}: Props) {
  return (
    <div className="sticky top-[53px] z-20 -mx-3 border-b border-border bg-bg-primary/95 px-3 py-2 backdrop-blur-md sm:-mx-4 sm:px-4 md:top-0 md:-mx-5 md:px-5">
      <nav
        className="flex gap-2 overflow-x-auto scrollbar-none"
        aria-label="Strategy page sections"
      >
        {SECTIONS.map((section) => {
          const Icon = section.icon;
          const isActive = active === section.id;
          const badge =
            section.id === "active" && activeCount > 0
              ? runningCount > 0
                ? `${runningCount} live`
                : String(activeCount)
              : null;

          return (
            <button
              key={section.id}
              type="button"
              onClick={() => onChange(section.id)}
              title={section.description}
              className={cn(
                "flex shrink-0 items-center gap-2 rounded-lg border px-3 py-1.5 text-left transition-all",
                isActive
                  ? "border-accent bg-accent-muted shadow-sm ring-1 ring-accent/30"
                  : "border-border bg-bg-secondary hover:border-accent/40 hover:bg-bg-hover"
              )}
            >
              <Icon
                className={cn(
                  "h-4 w-4 shrink-0",
                  isActive ? "text-accent" : "text-text-tertiary"
                )}
              />
              <span className="flex flex-col min-w-0">
                <span
                  className={cn(
                    "text-xs font-semibold whitespace-nowrap",
                    isActive ? "text-brand" : "text-text-primary"
                  )}
                >
                  <span className="sm:hidden">{section.shortLabel}</span>
                  <span className="hidden sm:inline">{section.label}</span>
                </span>
                <span className="sr-only">{section.description}</span>
              </span>
              {badge && (
                <span
                  className={cn(
                    "ml-1 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium",
                    isActive
                      ? "bg-accent/30 text-brand"
                      : "bg-bg-tertiary text-text-secondary"
                  )}
                >
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export function strategiesSectionFromParam(
  value: string | null
): StrategiesSection | null {
  if (value === "backtest") return "configure";
  if (value === "configure" || value === "active" || value === "audit") {
    return value;
  }
  return null;
}
