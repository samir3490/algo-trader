# Settings Validation Report

Signed-in settings screens were not opened. Defaults, resolvers, and risk functions were executed locally. Persistence after refresh, restart, and invalid UI input were not executed.

## Defaults checked in code and by execution

| Setting | Default | Executed check | Result |
| --- | --- | --- | --- |
| Stop loss | 4% | −4% triggers; −3% does not; explicit 2% triggers at −2% | PASS for percent interpretation |
| Take profit | 5% | Strategy sell queue uses this as a profit gate, not a hard exit | Observed in queue tests |
| Auto stop | on | Disabling it left a −10% position open in `applyPaperRiskExits` | PASS |
| Trailing stop | on | −2% after a ₹110 peak exited as trailing stop with a 5% trail | Behavior matches trail math; old unit test expected a 2% stop |
| Max positions | 10 | `canPlacePaperBuy` blocks when holdings count equals max | PASS |
| Max daily loss | 0 | Buy still allowed after ₹50,000 realized loss | FAIL as a protective default |
| Paper starting balance | ₹10,00,000 | Existing unit test passed | PASS in unit suite |
| Simulate brokerage | false | Default leaves cash gross of charges | FAIL for realistic paper P&L |
| Live auto trading | false | Default read from `DEFAULT_SETTINGS` | PASS |
| Strategy sell signals | false | Resolver requires `enableStrategySellSignals === true` for paper | Default is off |
| Min hold | 0 in `DEFAULT_SETTINGS` | Resolver fallback is 60 only when the field is missing | Default 0 means the stored default, not the fallback |
| Paper max order | ₹5,00,000 | Oversized order blocked by existing unit test | PASS |

A configured 2% stop is interpreted as 2%, not 0.02% or 200%. That check passed.

## Frontend versus backend

Not verified in the browser. Public settings page returned the app shell only.

Known inconsistencies from executed or source-checked values:

- `/api/cron/status` says max 5 positions. Stored default is 10.
- `resolveAutomationSettings` uses stop-loss fallback 2 and max-positions fallback 5 when fields are missing, while `DEFAULT_SETTINGS` uses 4 and 10.
- Strategy definition win rates are constants. They were not found on the settings page search, and the strategies UI was not opened while signed in.

## Settings with no confirmed runtime effect

These were not proven inert. They remain unverified because the signed-in UI and a full settings-to-scan trace were not executed:

- Notification toggles
- Several live-rule mirrors
- Square-off time outside the MIS unit tests
- Sector and minimum-signal rules during a real scan

## Isolation

Paper and live rule keys are separate in the existing live-rules unit tests, which passed. This audit did not flip a signed-in account from paper to live.

## Verdict

Settings reliability: **PASS WITH WARNINGS**. Percent interpretation of a 2% stop passed. Defaults for fees, daily loss, and public status text do not match a conservative trading setup. Persistence and UI validation are **NOT VERIFIED**.
