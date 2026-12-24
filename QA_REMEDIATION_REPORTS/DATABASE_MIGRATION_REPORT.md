# Database Migration Report

No destructive migration was applied. Paper capital was not reset. Strategies were not deleted. Historical fills were not edited.

## Settings

On the next settings load, a document without `chargeAndDailyLossDefaultsV1` is patched once:

- `simulateBrokerage` becomes true when the stored value is not already true
- `maxDailyLoss` becomes 50000 when the stored value is 0 or missing
- `chargeAndDailyLossDefaultsV1` is stored

After that flag exists, a later user choice of charges off or daily loss 0 is kept.

Loaders: client `getSettings`, strategy server `loadUserSettings`, admin `loadUserSettingsAdmin`.

## Paper charges

On the next paper-book load, historical charges are reconciled once when cash can be proven:

- If cash matches gross turnover, cash is reduced by recomputed charges and a `chargeAdjustments` entry is stored
- If cash already matches charge-adjusted cash, the book is marked reconciled and cash is unchanged
- If cash matches neither, cash is unchanged and the status is unresolved
- Existing trade rows keep their stored price, quantity, and charge fields

## Production

Deployed commit `971230f` contains these loaders. Production Firestore was not read from this machine because the pulled admin credential was empty. The first signed-in settings load, paper load, or strategy-user cron that uses the admin loaders applies the migration.
