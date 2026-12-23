# Open issues

Things noticed while doing a task that were outside it. Each says what was seen, where, and how to see it again. None has a decided fix: whoever picks one up should look, recommend what to do, and turn it into a task in `04-tasks.md` (or drop it) before changing code.

The seven from T39 were worked through on 2026-12-21; each has a **Status** line. One thing is left for a person: issue 2 on a real phone.

## From T39 (Android store app), 2026-12-20

### 1. Admin bottom menu runs off a phone screen
- **Seen:** on a phone-width screen the admin's bottom menu is wider than the screen; the last items are off the edge and cannot be tapped. Same in the browser and in the Android app.
- **See it:** sign in as the admin persona, browser at 375 px wide (or the emulator), look at the bottom menu.
- **Where:** `app/src/core/Layout.tsx` (the nav). Field users have fewer items and are not affected.
- **Status:** already fixed by T43 (the phone bar holds five items at most, the rest under More; kept by T52). Checked on 2026-12-21 and held by a new test at 375 px in `app/e2e/shell-screens.spec.ts`: every bar item is inside the screen and the page does not scroll sideways (commit 475b1a6).

### 2. Hand tests on the device ran on the build before the last push change
- **Seen:** the offline entry flow, the camera photo and the blocking screen were tested by hand on the emulator with a build made before push stopped calling the server when the outbox is empty (the version check moved to the end of the sync, `app/src/sync/runSync.ts`). The final build was made and checked to contain the change, but the hand tests were not repeated on it.
- **See it:** `npm run android -- feeding --install` on an emulator, then the steps in the T39 report (enter a day offline, close, reopen, go online; take an invoice photo; set `min_app_version` above `app/package.json`'s version).
- **Status:** repeated on 2026-12-21 on the emulator (Medium Phone, Android 17), on a debug build of the app code as of commit 154d345 (so with the changes for issues 3 and 4), driven by a script through the app's WebView, not by hand. All three passed: a day entered and submitted with the server out of reach (tunnel removed, adb server restarted, a request from the app failing) showed as not sent, was still there after the app was force-stopped and reopened, and reached the server once the tunnel was back (1 report, values 5 and 17); Take photo opened the camera app and the picture came back into the invoice form (the invoice was not saved); with `min_app_version` at 1.0.1 the blocking screen replaced every screen and the menu, and went away when the setting was removed. Still open: the same three on a real phone, by hand, before T40. A real camera and a real loss of signal were not part of this.

### 3. Admin writes skip the version check
- **Seen:** the admin places and users screens still call the one-argument `sync_push`, so they never send the app version and never learn the app is out of date. The field sync path sends it.
- **Where:** grep `rpc('sync_push'` in `app/src/modules/admin`.
- **Status:** fixed (commit e9698d3). The places, items and users screens push through `app/src/sync/pushOnline.ts`: the two-argument `sync_push` with the app version, and the answer is stored like the field sync's, so the blocking screen shows after an admin write too. The write is still applied, as for field entries.

### 4. One extra request per sync when there is nothing to send
- **Seen:** with an empty outbox each sync ends with a `sync_push` call with no mutations, only to get the version check. On a phone syncing often this is one more round trip each time.
- **Where:** `checkVersion` in `app/src/sync/push.ts`, called from `runSync.ts`.
- **Status:** fixed (commit 154d345). With nothing to send, the sync makes no `sync_push` call: it reads `min_app_version` from the copy of `app_setting` it has just pulled and compares on the device (`app/src/sync/version.ts`, the same rule and test cases as the server's `version_below`). A push that sends rows still takes the server's own answer. Seen on the emulator under issue 2. If the comparison rule ever changes, it changes in both places.

### 5. Full end-to-end run depends on manual setup steps
- **Seen:** `npm run e2e` passes only after, in order, `npx supabase db reset`, `npm run seed`, `npm run alerts:now`, and with the edge runtime running. The edge runtime container often stays stopped after `npx supabase start` (`npx supabase status` lists it under "Stopped services"); it needs `docker start supabase_edge_runtime_fieldmis`. Without these, the alerts and users specs fail in ways that look like bugs.
- **Also:** the pgTAP suite needs a fresh reset with no seed, so it cannot run in the same database state as the e2e suite.
- **Status:** fixed (commit 2ca1839). `npm run e2e:prepare` does the reset, the seed and the alerts, starts the Edge Functions container if it is stopped and waits until the functions answer; `npm run e2e:full` runs it and then the tests; `npm run db:test:fresh` resets and runs pgTAP. The two suites still need different database states, so `e2e:prepare` is needed again after the database tests. Written up in `docs/new-project.md` section 8 and `app/e2e/README.md`. Not exercised: the branch that starts a stopped container (it was running each time).

### 6. `npm run android` does not exit after building
- **Seen:** the APK is written in about a minute (`app/android/app/build/outputs/apk/debug/app-debug.apk`) but the command keeps running, apparently because the Gradle daemon keeps the output open.
- **Where:** `app/scripts/build-android.ts`, the `gradlew assembleDebug` step.
- **Status:** fixed (commit d3fc049). Gradle runs with `--no-daemon`. Seen again first: with the output piped the command had not exited after 200 seconds; with the change it exits in 16 to 23 seconds and leaves no Java process. It shows only when something reads the command's output (a pipe); with the output sent to a file it had exited before too.

### 7. Testing the app against a local server needs an adb tunnel
- **Seen:** the Android app runs at `https://localhost`, so a local Supabase must be addressed as `http://127.0.0.1:54321` and reached with `adb reverse tcp:54321 tcp:54321`. When going offline in a test, removing the tunnel is not enough: open connections keep working until the adb server is restarted. Easy to get a false pass on the offline test.
- **Where:** written in `app/scripts/build-android.ts`; not in `docs/deploy.md` or `docs/new-project.md`.
- **Status:** fixed (commit 93c7288). Written up in `docs/new-project.md`, section 9 ("On an Android phone or emulator"), with the steps for a real offline test, and `npm run android -- <client> --install` now opens the tunnel itself for a local server. Both traps were seen again on the emulator: 20 seconds after `adb reverse --remove` the app still reached the server, and so it did in airplane mode; after `adb kill-server` it did not. Not added to `docs/deploy.md`: a deployed server is reached over https and needs no tunnel.
