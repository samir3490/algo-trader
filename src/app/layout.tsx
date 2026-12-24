import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import AppShell from "@/components/layout/app-shell";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "AlgoTrader | Agrasen Technologies",
  description:
    "AlgoTrader by Agrasen Technologies — automated trading for NSE and BSE with paper trading, strategy backtesting, and Zerodha execution.",
  icons: {
    icon: "/brand/agrasen-logo.svg",
  },
};

const themeBoot = `
(function(){
  try {
    var stored = localStorage.getItem("algotrader-theme") || "system";
    var dark = stored === "dark" || (stored !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.dataset.themePref = stored;
  } catch (e) {
    document.documentElement.dataset.theme = "dark";
  }
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body className="min-h-screen bg-bg-primary">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
