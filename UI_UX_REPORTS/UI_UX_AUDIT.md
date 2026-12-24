# UI/UX audit

Audit date: 24 Dec 2026. Source of truth: the existing Next.js app.

## What exists

Pages: Dashboard, Paper Trading, Live Trading, IPO, Strategies, Analytics, Orders, Settings, Login.

The app already had a sidebar, mobile bottom navigation, paper and live books, charts, settings, and Google sign-in.

## Problems found

- The interface was a light gold admin layout. Paper and live sections used hard-coded sky and emerald colors that would not survive a dark theme.
- The Agrasen logo image rendered at zero size, so branding was mostly text.
- Market status lived in the sidebar and was easy to miss.
- Paper and live books were distinguished mainly by pastel backgrounds.
- Mobile navigation listed five modules and hid Orders, Analytics, and Settings.
- Zoom was disabled in the viewport.
- Several labels said prices were live even though delayed quotes can be used for display.
- Dashboard chart axis colors were hard-coded for a light background.

## What this pass does not invent

The app has no dedicated stock-detail route, watchlist route, or notification center. Those modules were not added. Chart ranges stay at the existing Week, Month, Year, and All periods because adding Today or 3 months would change portfolio chart calculation.

## Redesign plan used

1. Keep trading logic, APIs, and auth unchanged.
2. Add theme tokens and restyle the shell.
3. Make paper and live unmistakable.
4. Keep existing page functions and data.
5. Leave production undeployed until approved.
