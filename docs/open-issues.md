# Open issues

Things noticed while doing a task that were outside it. Each says what was seen, where, and how to see it again. None has a decided fix: whoever picks one up should look, recommend what to do, and turn it into a task in `04-tasks.md` (or drop it) before changing code.

## From T39 (Android store app), 2026-12-20

### 1. Admin bottom menu runs off a phone screen
- **Seen:** on a phone-width screen the admin's bottom menu is wider than the screen; the last items are off the edge and cannot be tapped. Same in the browser and in the Android app.
- **See it:** sign in as the admin persona, browser at 375 px wide (or the emulator), look at the bottom menu.
- **Where:** `app/src/core/Layout.tsx` (the nav). Field users have fewer items and are not affected.

### 2. Hand tests on the device ran on the build before the last push change
- **Seen:** the offline entry flow, the camera photo and the blocking screen were tested by hand on the emulator with a build made before push stopped calling the server when the outbox is empty (the version check moved to the end of the sync, `app/src/sync/runSync.ts`). The final build was made and checked to contain the change, but the hand tests were not repeated on it.
- **See it:** `npm run android -- feeding --install` on an emulator, then the steps in the T39 report (enter a day offline, close, reopen, go online; take an invoice photo; set `min_app_version` above `app/package.json`'s version).

### 3. Admin writes skip the version check
- **Seen:** the admin places and users screens still call the one-argument `sync_push`, so they never send the app version and never learn the app is out of date. The field sync path sends it.
- **Where:** grep `rpc('sync_push'` in `app/src/modules/admin`.

### 4. One extra request per sync when there is nothing to send
- **Seen:** with an empty outbox each sync ends with a `sync_push` call with no mutations, only to get the version check. On a phone syncing often this is one more round trip each time.
- **Where:** `checkVersion` in `app/src/sync/push.ts`, called from `runSync.ts`.

### 5. Full end-to-end run depends on manual setup steps
- **Seen:** `npm run e2e` passes only after, in order, `npx supabase db reset`, `npm run seed`, `npm run alerts:now`, and with the edge runtime running. The edge runtime container often stays stopped after `npx supabase start` (`npx supabase status` lists it under "Stopped services"); it needs `docker start supabase_edge_runtime_fieldmis`. Without these, the alerts and users specs fail in ways that look like bugs.
- **Also:** the pgTAP suite needs a fresh reset with no seed, so it cannot run in the same database state as the e2e suite.

### 6. `npm run android` does not exit after building
- **Seen:** the APK is written in about a minute (`app/android/app/build/outputs/apk/debug/app-debug.apk`) but the command keeps running, apparently because the Gradle daemon keeps the output open.
- **Where:** `app/scripts/build-android.ts`, the `gradlew assembleDebug` step.

### 7. Testing the app against a local server needs an adb tunnel
- **Seen:** the Android app runs at `https://localhost`, so a local Supabase must be addressed as `http://127.0.0.1:54321` and reached with `adb reverse tcp:54321 tcp:54321`. When going offline in a test, removing the tunnel is not enough: open connections keep working until the adb server is restarted. Easy to get a false pass on the offline test.
- **Where:** written in `app/scripts/build-android.ts`; not in `docs/deploy.md` or `docs/new-project.md`.
