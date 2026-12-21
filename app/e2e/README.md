# End-to-end tests

`npm run e2e` runs the Playwright specs against the local Supabase stack.

They pass only on a prepared stack: a fresh reset, the seed, the missing-day alerts raised, and the Edge Functions answering. From the repository root, `npm run e2e:prepare` does all of that (it empties the local database), and `npm run e2e:full` does it and then runs the specs. The steps one by one are in `docs/new-project.md`, sections 5 to 8.

The database tests (`npm run db:test`) need an empty database instead: `npm run db:test:fresh` resets and runs them. Run `e2e:prepare` again before the next end-to-end run.

## Screenshots

- Only `whole-app.spec.ts` writes pictures, and only to `docs/design/screens/final/`. Its clock is fixed to a working day, so a second run writes the same files.
- Every other spec writes nothing. Set `E2E_SHOTS=1` to make them save their per-task pictures to `docs/design/screens/<task id>/` (for example `E2E_SHOTS=1 npx playwright test e2e/top-bar.spec.ts`). The folder names and the helpers are in `e2e/shots.ts`.
