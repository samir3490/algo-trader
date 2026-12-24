# Redesign summary

Branch: `ui/professional-redesign`. Production was not updated.

## Pages touched

- Login: quieter sign-in, visible logo, theme control.
- Dashboard: paper and live books use theme tokens; chart ticks follow the theme.
- Paper Trading: simulated label, and quote status no longer says prices are live.
- Live Trading: real-money header uses the live theme tokens.
- App shell: sidebar, top bar, mobile More menu.

Other pages inherit the new tokens, cards, and dark-theme compatibility rules. Their trading controls and data flows were left in place.

## Components created

- `src/components/layout/theme-provider.tsx`
- `src/components/layout/theme-select.tsx`
- `src/components/layout/top-bar.tsx`

## Components improved

- Sidebar, main content, mobile navigation, brand logo, buttons, banners, page header.

## Files modified

- `src/app/globals.css`
- `src/app/layout.tsx`
- `src/app/login/page.tsx`
- `src/app/dashboard/page.tsx`
- `src/app/paper-trading/page.tsx`
- `src/app/live-trading/page.tsx`
- `src/components/layout/*`
- `src/components/brand/brand-logo.tsx`
- `src/components/dashboard/live-trading-strip.tsx`
- `src/components/ui/button.tsx`
- `src/components/ui/banner.tsx`
- `src/components/ui/page-header.tsx`

## Not changed

Trading algorithms, calculations, order placement, risk rules, strategy ownership, API routes, stored trades, paper capital, and live-trading enablement.

## Approval needed before further work

- Extra equity-curve ranges such as Today, 3 months, and 6 months need a portfolio-calculation change.
- A stock detail page, watchlist page, or notification center would be new product surface, not a restyle.
- Production deploy waits for approval.
