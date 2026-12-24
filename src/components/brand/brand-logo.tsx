"use client";

import Image from "next/image";
import { cn } from "@/lib/utils";

type BrandLogoProps = {
  /** Show product name beside company logo */
  showProduct?: boolean;
  productName?: string;
  collapsed?: boolean;
  className?: string;
  variant?: "sidebar" | "login" | "compact";
};

export default function BrandLogo({
  showProduct = true,
  productName = "AlgoTrader",
  collapsed = false,
  className,
  variant = "sidebar",
}: BrandLogoProps) {
  const logoHeight =
    variant === "login" ? 56 : variant === "compact" ? 28 : collapsed ? 36 : 40;

  return (
    <div className={cn("flex items-center gap-3 min-w-0", className)}>
      <div
        className={cn(
          "logo-plate shrink-0 flex items-center justify-center overflow-hidden",
          variant === "login"
            ? "rounded-md ring-1 ring-border px-2 py-1.5"
            : "rounded-md ring-1 ring-border px-1.5 py-1"
        )}
      >
        <Image
          src="/brand/agrasen-logo.svg"
          alt="Agrasen Technologies"
          width={variant === "compact" ? 108 : 132}
          height={logoHeight}
          className="object-contain"
          style={{ height: logoHeight, width: "auto" }}
          priority={variant === "login"}
        />
      </div>
      {showProduct && !collapsed && (
        <div className="min-w-0 leading-tight">
          <p
            className={cn(
              "font-bold tracking-tight text-text-primary truncate",
              variant === "login" ? "text-xl" : "text-sm"
            )}
          >
            {productName}
          </p>
          <p className="text-[10px] uppercase tracking-[0.2em] text-text-tertiary truncate">
            by Agrasen Technologies
          </p>
        </div>
      )}
    </div>
  );
}
