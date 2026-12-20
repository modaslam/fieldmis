# End-to-end tests

`npm run e2e` runs the Playwright specs against the local Supabase stack (see `docs/` and the repo README for reset and seed).

## Screenshots

- Only `whole-app.spec.ts` writes pictures, and only to `docs/design/screens/final/`. Its clock is fixed to a working day, so a second run writes the same files.
- Every other spec writes nothing. Set `E2E_SHOTS=1` to make them save their per-task pictures to `docs/design/screens/<task id>/` (for example `E2E_SHOTS=1 npx playwright test e2e/top-bar.spec.ts`). The folder names and the helpers are in `e2e/shots.ts`.
