# Regression test report

## Baseline

Before the redesign, `npm test` passed: 322 tests, 0 failures.

## After the redesign

- `npm test` passed: 322 tests, 0 failures.
- `npm run build` completed successfully.
- Login still uses Google sign-in.
- `/dashboard` still redirects to `/login` when signed out.

## Not verified

- Signed-in button, form, and settings checks.
- Live broker connection status in the new top bar. The unused store flag was left unused so the bar does not claim Zerodha is disconnected.
- Financial values on the dashboard after login.
- Production deploy. This branch was not merged to master.
