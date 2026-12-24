"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme, type ThemePreference } from "@/components/layout/theme-provider";
import { cn } from "@/lib/utils";

const options: { id: ThemePreference; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "system", label: "System", icon: Monitor },
];

export default function ThemeSelect({ compact = false }: { compact?: boolean }) {
  const { preference, setPreference } = useTheme();

  return (
    <div
      className="inline-flex items-center rounded-md border border-border bg-bg-tertiary p-0.5"
      role="group"
      aria-label="Theme"
    >
      {options.map((option) => {
        const Icon = option.icon;
        const active = preference === option.id;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={active}
            title={option.label}
            onClick={() => setPreference(option.id)}
            className={cn(
              "inline-flex min-h-9 min-w-9 items-center justify-center gap-1 rounded px-2 text-xs font-medium transition-colors",
              active
                ? "bg-bg-secondary text-text-primary"
                : "text-text-tertiary hover:text-text-primary"
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {!compact && <span className="hidden xl:inline">{option.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
