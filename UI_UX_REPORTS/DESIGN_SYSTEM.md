# AlgoTrader design system

AlgoTrader by Agrasen Technologies uses one token set for light and dark themes.

## Themes

- Dark: terminal background `#0B1018`, surface `#111827`, card `#151D2B`, border `#253044`, text `#F1F5F9`.
- Light: background `#F4F6F8`, surface `#FFFFFF`, text `#0F172A`.
- Preference: Light, Dark, or System. Stored in `localStorage` key `algotrader-theme`.

## Color roles

- Accent: blue, used for navigation and primary actions.
- Paper: blue family, labeled Simulated.
- Live: green family, labeled Real money.
- Profit and loss: green and red, always paired with a sign or label.
- Warning: amber.

Profit and loss colors are brighter on the dark theme so small figures stay readable.

## Typography

- Inter for interface text.
- Tabular numerals on the document so prices do not shift layout.
- Indian grouping comes from the existing `formatCurrency`, `formatNumber`, and `formatPercent` helpers.

## Layout

- Desktop: collapsible sidebar and a top bar.
- Mobile: top brand bar and bottom navigation for Home, Paper, Live, Strategies, and More.
- Only routes that exist are listed. There is no separate Watchlist, Positions, or Backtest route.

## Components

Shared pieces already in the app were restyled rather than replaced: cards, buttons, page headers, banners, stat cards, and the brand logo.

The existing Agrasen logo stays on a white plate so the dark wordmark remains readable in both themes.
