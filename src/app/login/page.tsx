"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { Loader2 } from "lucide-react";
import BrandLogo from "@/components/brand/brand-logo";
import ThemeSelect from "@/components/layout/theme-select";

export default function LoginPage() {
  const { user, loading, signInWithGoogle } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && user) {
      router.push("/dashboard");
    }
  }, [user, loading, router]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-primary">
        <Loader2 className="h-6 w-6 animate-spin text-accent" />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-bg-primary">
      <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <BrandLogo variant="compact" showProduct />
        <div className="self-start sm:self-auto">
          <ThemeSelect compact />
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center px-4 pb-10">
        <div className="w-full max-w-md rounded-lg border border-border bg-bg-secondary p-6 sm:p-8">
          <p className="type-label">Secure sign-in</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-text-primary">
            AlgoTrader
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Paper trading, strategy research, and broker execution for NSE and BSE.
          </p>

          <button
            type="button"
            onClick={signInWithGoogle}
            className="mt-6 flex min-h-12 w-full items-center justify-center gap-3 rounded-md border border-border bg-bg-tertiary px-4 text-sm font-medium text-text-primary hover:bg-bg-hover"
          >
            <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
                fill="#4285F4"
              />
              <path
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                fill="#34A853"
              />
              <path
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                fill="#FBBC05"
              />
              <path
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                fill="#EA4335"
              />
            </svg>
            Sign in with Google
          </button>

          <p className="mt-6 text-xs leading-relaxed text-text-tertiary">
            Access stays behind your Google account. Live orders are placed only
            after you connect a broker and turn live trading on.
          </p>
        </div>
      </div>

      <p className="pb-6 text-center text-[11px] text-text-tertiary">
        AlgoTrader by Agrasen Technologies
      </p>
    </div>
  );
}
