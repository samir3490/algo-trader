# Responsive test report

## Checked in the browser

- Login at the default desktop viewport, light and dark.
- Login at 375px and 320px. No horizontal overflow.
- At 320px the brand and theme control stack, and the sign-in button stays fully visible.
- Unauthenticated `/dashboard` still redirects to `/login`.

## Not visually checked

Signed-in pages could not be opened in this session because Google sign-in was not completed. Desktop sidebar, top bar, paper book, live book, strategies, orders, analytics, IPO, and settings were restyled in code and compiled, but they were not screenshot after login.

Breakpoints requested for a full signed-in pass: 320, 360, 375, 390, 414, 768, 1024, 1280, 1366, 1440, and 1920. Those still need a signed-in browser review before production.

## Screenshots

Before and after screenshots were captured in the browser during this session:

- Before: production login, light gold card.
- After: local login, light and dark, plus 320px mobile.
