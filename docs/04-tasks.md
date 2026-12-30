# Tasks

58 tasks in 9 phases. T40 is the one still to do. Do tasks in order within a phase; phases 2 to 5 each depend on phases 0 and 1.

## Taking a task

Read `CONTRIBUTING.md` first, then the sections of the docs the task names. Do only that task. When its "Done when" checks pass, tick it in the list below.

**Level** says how much care a task needs:
- **easy**: one or two files, pattern already exists in the repo.
- **medium**: several files, clear rules.
- **hard**: security rules, sync, or sums that must be right. Have the result reviewed before building on it.

Each task ends with its tests passing: `supabase test db` for database work, `npm test` in `app/` for app logic, `npm run e2e` where the task says so.

Things noticed during a task but outside it go in [open-issues.md](open-issues.md), for review before they become tasks.

## Progress

- [x] Phase 0: T01 ✓ T02 ✓ T03 ✓ T04 ✓ T05 ✓ T06 ✓ T07 ✓
- [x] Phase 1: T08 ✓ T09 ✓ T10 ✓ T11 ✓ T12 ✓
- [x] Phase 2: T13 ✓ T14 ✓ T15 ✓ T16 ✓
- [x] Phase 3: T17 ✓ T18 ✓ T19 ✓ T20 ✓
- [x] Phase 4: T21 ✓ T22 ✓ T23 ✓ T24 ✓ T25 ✓ T26 ✓
- [x] Phase 5: T27 ✓ T28 ✓ T29 ✓ T30 ✓ T31 ✓ T32 ✓
- [ ] Phase 6: T33 ✓ T34 ✓ T35 ✓ T36 ✓ T37 ✓ T38 ✓ T39 ✓ T40
- [x] Phase 7 (the look): T41 ✓ T42 ✓ T43 ✓ T44 ✓ T45 ✓ T46 ✓ T47 ✓ T48 ✓ T49 ✓ T50 ✓ T51 ✓
- [x] Phase 8 (fixes after the look): T52 ✓ T53 ✓ T54 ✓ T55 ✓ T56 ✓ T57 ✓ T58 ✓ T59 ✓

---

## Phase 0: Foundation

### T01 Scaffold · easy
**Do:** Create the layout in architecture §4. `app/`: Vite + React + TypeScript, Tailwind, Vitest, ESLint, i18next with `en.json`. `supabase/`: `supabase init`, local stack runs. Root `package.json` scripts: `dev`, `test`, `db:reset`, `db:test`, `e2e`. Pin every dependency version. Add `.env.example`. `git init`, `.gitignore`.
**Done when:** `npm run dev` serves a page that says the app name; `supabase start` and `supabase db reset` succeed; `npm test` runs one passing sample test.

### T02 Shared columns and triggers · medium
**Read:** data model §1.
**Do:** Migration with: a `touch_row()` trigger function that sets `created_at/by` on insert and `updated_at/by`, `version = version + 1` on insert and update, ignoring any values the client sent; a helper `add_sync_columns(table)` that adds the synced columns and attaches the trigger. Enable `pgtap`. Revoke all from `anon` by default.
**Done when:** pgTAP test on a scratch table proves the client cannot set `updated_at` or `version`, and `version` goes 1, 2, 3 over three writes.

### T03 Places · medium
**Read:** data model §2 (place_type, place, place_closure, place_link, place_target, calendar_exception).
**Do:** Migration for those six tables. Trigger maintaining `place_closure` on insert and on `parent_id` change (rebuild the moved subtree's rows). Refuse a move that would make a cycle. Refuse a parent whose type is not the child's `parent_type_key`. Exclusion constraints for non-overlapping date ranges on `place_link` (per `to_place_id`) and `place_target` (per place and key). Functions `place_setting(place_id, column)` returning the nearest ancestor's non-null `timezone`, `currency_code`, `locale`, `working_weekdays`, and `place_today(place_id)` returning the current date in the place's time zone.
**Done when:** pgTAP: a 4-level tree has the right closure rows; moving a region moves its descendants in closure; cycle refused; overlapping enrolment refused; `place_today` differs correctly for two time zones.

### T04 Roles, assignments and `can()` · hard
**Read:** data model §2 (from profile to the end), architecture §6.
**Do:** Migration for `profile`, `role`, `role_permission`, `assignment`. The `can(permission, place_id)` function exactly as specified, including the `supplies` link case. A view `my_permissions` listing `(permission, place_id)` for the caller's assignments. Row-level security for every table from T03 and this task: read needs any assignment reaching the place; write needs `admin.places` or `admin.users` as fitting. A user can always read their own profile and assignments. Seed helper for tests: `test_login(user_id)` setting the JWT claims.
**Done when:** pgTAP covers at least: chef at kitchen K1 reaches K1 and the classes of a school K1 supplies; chef does not reach K2 or a school K2 supplies; teacher at school S1 reaches S1 and its classes and nothing else; manager at region R reaches all beneath R and nothing in another region; an expired `supplies` link stops reaching; a user with no assignment reads nothing; `anon` reads nothing.

### T05 Audit log · medium
**Read:** data model §7 (audit_log).
**Do:** `audit_log` table, insert-only grants. Generic trigger function `audit_row()` writing old and new row as jsonb, the actor from `auth.uid()`, `reason` and `mutation_id` from `current_setting('app.reason', true)` and `current_setting('app.mutation_id', true)`, and the row's `place_id` (resolved per table through a small lookup function, since not every table has the column directly). Helper `add_audit(table)`. Attach to all tables so far. Read policy: caller can reach the row's place.
**Done when:** pgTAP: insert, update, soft delete each write one audit row with correct old/new; reason is captured when set; nobody can update or delete audit rows; a chef cannot read another kitchen's audit rows.

### T06 Configuration loader and demo data · medium
**Read:** architecture §7, data model §2–4 and §7 (app_setting), `00-source-requirements.md`.
**Do:** `app_setting` table. Write `config/feeding.example.json` describing the feeding programme: place types (country, region, kitchen, school, class), four roles with the permissions in data model §2, metric `meals_served` with target `enrolment`, categories veggies/charcoal/dry stock, units kg/l/tin/bag/tray, settings with the defaults in the spec. A JSON Schema for the file. A script `supabase/seed/load-config.ts` that validates and upserts it (tables that do not exist yet are skipped with a warning, so later tasks extend the loader). A script `seed-demo.ts` creating one country, 2 regions, 3 kitchens, 6 schools with 3 classes each, enrolment figures, supply links and one user per role with passwords written only to `.env.local`.
**Done when:** `npm run db:reset && npm run seed` gives a database where each demo user can sign in; running the loader twice changes nothing.

### T07 App shell · medium
**Read:** architecture §3, §4, §6.
**Do:** Sign-in screen (Supabase Auth, email or login name plus password, see architecture §6). Session kept across restarts. Fetch `my_permissions` and the user's places; a `useCan(permission, placeId?)` hook. Layout with bottom navigation on phones and side navigation on wide screens, items shown by permission. A place picker for users who reach more than one reporting place. Language switch. All text through i18next; place-type labels from the database. Empty placeholder pages for each module.
**Done when:** each demo user signs in and sees only their own navigation items; Vitest covers `useCan`; no hard-coded "kitchen" or "school" string in `app/src` (add a lint rule or test that greps for it).

---

## Phase 1: Offline

### T08 Local store and first pull · hard
**Read:** architecture §5, data model §8.
**Do:** SQL function `sync_pull(cursors jsonb)` as specified, driven by a table registry (name, reference or transaction, place column or lookup) so later tasks register tables in one line. Dexie database with stores mirroring the synced tables so far, plus `sync_state` and `my_permissions`. `pull()` in `app/src/sync/` that pages until done and stores cursors. Called on sign-in.
**Done when:** pgTAP: `sync_pull` returns only rows the caller reaches, includes soft-deleted rows, honours cursors and the per-call cap. Vitest with fake-indexeddb: two pulls in a row store each row once; a row changed on the server is updated locally.

### T09 Outbox and push · hard
**Read:** architecture §5, data model §7 (sync_mutation).
**Do:** `sync_mutation` table. SQL function `sync_push(mutations jsonb)` exactly as specified: idempotent by mutation id, permission check per record through a per-table rule in the registry, sets `app.reason` and `app.mutation_id` for the audit trigger, returns a result per record (`applied`, `overwrote`, `rejected` with reason), never raises for one bad record. Tables are writable from the app only through this function: remove direct insert/update/delete grants on synced tables from `authenticated`. App side: `write(table, row, {reason})` that updates the local store and appends to the outbox in one transaction; `push()` sending batches of 50 oldest first and clearing acknowledged records.
**Done when:** pgTAP: same mutation sent twice is applied once; a mutation outside the user's reach is `rejected` and the next one in the batch is still applied; stale `base_version` gives `overwrote` and both versions are in the audit log. Vitest: a local write is in the store and outbox together or in neither.

### T10 Sync loop and status · medium
**Do:** A sync controller that runs push then pull on app start, on the browser's `online` event, 2 seconds after any local write, and every 5 minutes; one run at a time; backs off on failure. A status element always visible in the layout: unsent count, last sent time, offline mark. A screen listing rejected records with reason and a discard button. Online-only pages show a "needs connection" state when offline.
**Done when:** Vitest for the controller's scheduling and back-off with a mocked clock; manual check noted in the task: with network off in dev tools, writes count up; turning it on drains them.

### T11 Installable app · medium
**Read:** architecture §9.
**Do:** `vite-plugin-pwa` with a service worker that precaches the app so it opens with no connection. Manifest with name and icons from configuration. An update prompt when a new version is deployed (never auto-reload over unsent form input). On iPhone Safari when not installed, show a blocking explainer on how to add to home screen. Ask for persistent storage (`navigator.storage.persist()`) after sign-in.
**Done when:** Playwright: load once, go offline, reload, the app shell renders and the signed-in user is still signed in.

### T12 Offline end-to-end test · medium
**Do:** Playwright test harness against local Supabase with demo seed: helpers to sign in as a role, go offline and online, wait for the outbox to drain, and query the database. One test using a scratch synced table (or `place.name` as admin): edit offline, reload the page while offline, come online, row is on the server.
**Done when:** `npm run e2e` passes in CI mode, twice in a row.

---

## Phase 2: The daily report

### T13 Daily report tables and rules · hard
**Read:** data model §3, spec §4.2.
**Do:** Migrations for `metric`, `menu_option`, `daily_report`, `count_line`; sync columns, audit, registry entries. Read policy: `daily.view` at the report's place for reports, at the line's place for count lines. Write rule used by `sync_push`: the edit rules in data model §3 (correction window, reason required once submitted, no future dates, line's place must be supplied by the report's place on that date). Extend the config loader for metrics.
**Done when:** pgTAP: chef writes today and 3 days ago, refused 4 days ago; manager writes any day; change to a submitted report without reason refused, with reason applied and reason in audit; teacher reads only own school's lines; a line for a class the kitchen does not supply is refused.

### T14 The day's entry screen: counts · medium
**Read:** spec §4.2 and §4.6 (TR-2).
**Do:** In `modules/daily`: date control defaulting to today with previous and next day; the schools the kitchen supplies as collapsible groups, each class a row with a large numeric input and its enrolment shown faintly beside it; school and grand totals; menu chips; note; a Save draft that happens automatically on every change, and a Submit button. Reads and writes the local store only. Shows the day's state: draft, submitted, sent to server or not.
**Done when:** Vitest for totals and for the mapping from form to `daily_report` and `count_line` rows; Playwright: chef enters a day offline, submits, comes online, rows are on the server with status `submitted`.

### T15 Corrections and history · medium
**Do:** Opening a submitted day shows it read-only with an Edit button. Editing then saving asks for a reason (required) and sends it with every changed row. Outside the correction window the chef sees why editing is unavailable. A History panel on the day listing changes from `audit_log` (online only): who, when, what changed from and to, reason. Managers reach any kitchen's day through the place picker.
**Done when:** Playwright: chef corrects yesterday with a reason; manager sees the change in History with old and new values.

### T16 Own history list · easy
**Do:** A list of the last 60 days for the current kitchen from the local store: date, total served, state, tap to open. Works offline.
**Done when:** Vitest for the list query; visible offline in Playwright.

---

## Phase 3: Stock

### T17 Items, units, vendors, prices · medium
**Read:** data model §4.
**Do:** Migrations for `uom`, `item_category`, `item`, `item_place_setting`, `item_price`, `vendor`, `vendor_category`; sync, audit, registry. Read: any signed-in user reaching the relevant place. Write: `admin.items`. Function `item_setting(item_id, place_id, column)` nearest ancestor wins. Function `item_price_on(item_id, place_id, day)`. Extend config loader and demo seed (about 20 items across the three categories, with prices).
**Done when:** pgTAP for nearest-ancestor settings, price by date, and write refusal for non-admins.

### T18 Stock ledger and sums · hard
**Read:** data model §4 (stock_movement and Derived).
**Do:** Migration for `stock_movement` with the sign check per kind; sync, audit, registry. Read: `stock.view` at the place. Write through `sync_push`: `consumption` and `receipt` follow the daily report's edit rules (same window, reason once the day is submitted); `opening`, `adjustment`, `wastage` need `stock.adjust`. Trigger refusing a change of `uom_code` on an item that has movements. `stock_balance` view, `stock_daily` and `stock_usage` functions. In `app/src/modules/stock/sums.ts`, the same sums over local rows. One shared JSON fixture of movements with expected results, used by both the pgTAP test and the Vitest test.
**Done when:** both test suites pass on the shared fixture, including: a correction to an old movement changes every later closing balance; soft-deleted movements are ignored; opening for a day equals closing of the day before.

### T19 Stock on the day's screen · medium
**Do:** Add two sections to the day's entry screen. **Used today:** items the kitchen has in stock or has used in the last 14 days first, then a search for the rest; each with quantity input, unit shown, and balance after. **Received today:** add rows of item, quantity, vendor (from the vendor list, or type a new name which creates a vendor pending admin review), optional unit cost. Writes `stock_movement` rows linked to the report.
**Done when:** Playwright: chef records usage and a receipt offline; after sync, `stock_daily` on the server shows them; the balance shown on the device equals `stock_balance` on the server.

### T20 Stock screens · medium
**Do:** In `modules/stock`: balances list per kitchen (item, balance, unit, red when below reorder level or negative), filter by category; item detail with the ledger for a date range showing opening, each movement, closing; an "Opening stock / adjustment" form for those with `stock.adjust`. Local store for the user's own kitchen, server for managers looking across kitchens.
**Done when:** Vitest for the ledger view model; Playwright: manager records an adjustment with a note and the balance changes.

---

## Phase 4: Watching

### T21 Report functions · hard
**Read:** data model §6 (Report functions).
**Do:** `count_summary`, `count_vs_target`, `entry_calendar` as SQL functions, security invoker, with indexes that make them fast on a year of data for 50 kitchens (add a seed script generating that volume and note timings in the task's commit message). Working-day logic in one function `is_working_day(place_id, day)`. Only `submitted` reports count.
**Done when:** pgTAP on a small hand-checked fixture for each grain and grouping, week boundaries (ISO weeks), enrolment changing mid-range, exceptions closing and opening days; a teacher calling `count_summary` gets only their school; each function returns in under 500 ms on the volume seed.

### T22 Alerts · hard
**Read:** data model §6 (alert, notification, how each is raised).
**Do:** `alert` and `notification` tables with policies; notification in the sync registry. Functions `raise_missing_entries()`, `check_low_stock(place_id, item_id)`, `check_high_usage(report_id)`, `check_over_target(report_id)`, each idempotent through the unique key and each resolving its own alerts when the condition clears. Every function that depends on the time takes an optional `p_now timestamptz default now()` so tests can fix the clock. Wire them: `pg_cron` every 30 minutes for missing entries; trigger on movement write for low stock; on report submit for the other two. Each new alert creates notifications for users with `daily.enter` at the place (missing entry, low stock) and `watch.view` above it.
**Done when:** pgTAP with a frozen clock helper: missing entry raised after cut-off in the place's time zone, not before, not on a closed day, resolved when the report arrives; high usage not raised with fewer than 7 days of history; running each function twice creates no duplicates.

### T23 Dashboard · medium
**Read:** spec §4.5.
**Do:** In `modules/watch`: filter bar (place tree picker limited to the user's reach, date range with presets today/week/month/quarter/year/custom, grain). Tiles: served today, percentage of enrolment, kitchens reported today out of expected, open alerts. Charts: served over time (line), by school and by kitchen (bar), stock used by item (bar) with kitchen filter. Table of current balances. Online only, TanStack Query, sensible caching.
**Done when:** Vitest for the mapping from function results to chart series; Playwright: admin sees all, manager sees only their region's totals.

### T24 Calendar · easy
**Do:** Month grid per kitchen from `entry_calendar`: entered green, missing red, non-working grey, future blank; tap a day to open it. For admins a compact all-kitchens view: one row per kitchen, one cell per day of the month.
**Done when:** Playwright: a seeded missing day shows red and opens the entry screen for that date.

### T25 Alerts inbox and notifications · easy
**Do:** Bell in the layout with unread count from the local `notification` store. List of notifications; tapping goes to the day, item or invoice. For `watch.view` users an Alerts page: filter by kind and place, acknowledge.
**Done when:** Playwright: chef with a missing day sees the notification after sync and it opens the right date.

### T26 Copy, download, and the teacher page · easy
**Do:** A shared `<DataTable>` in `ui/` used by every table in `modules/watch` and `modules/stock`, with Copy (tab-separated to clipboard), CSV and XLSX buttons (SheetJS, loaded only when used). File names carry the report name and date range. Exports contain the data rows behind the view, not only the visible page.
**Done when:** Vitest: CSV escaping of commas, quotes and newlines; XLSX numbers are numbers and dates are dates. A teacher-only page "My school" (served per day and class, trend chart, no edit controls) is built on the same table and chart parts and covered by a Playwright check that no input or edit button is present.

---

## Phase 5: Requests and invoices

### T27 Requisition tables and status rules · hard
**Read:** data model §5.
**Do:** Migrations for `requisition`, `requisition_line`; sync, audit, registry. Trigger enforcing the allowed status moves and who may make them. Lines editable only in `draft` by the requester, and `qty_approved` only by `req.approve` while `submitted`.
**Done when:** pgTAP walks every allowed move and at least six forbidden ones (chef approving, editing lines after submit, skipping from draft to approved, and so on).

### T28 Requisition form · medium
**Do:** In `modules/procurement`: New request: choose category and period; the form lists that category's items with current balance (from local sums, with "as of" time), average daily use over the last 28 days, and a quantity input. Save draft, Submit. List of own requests with status. Works offline up to submit; submission is queued like any write.
**Done when:** Playwright: chef drafts offline, submits, comes online; status `submitted` on the server; `stock_on_hand` matches the balance at creation.

### T29 Approval · medium
**Do:** Approvals page for `req.approve`: queue of submitted requests; detail with requested quantities, editable approved quantities, vendor picker filtered by category, Approve, or Reject with a required note. Chef sees the decision and note; a rejected request can be reopened as a draft.
**Done when:** Playwright: full path chef submits, admin changes one quantity and approves, chef sees approved quantities.

### T30 Email to vendor · medium
**Do:** `outbound_message` table. Edge Function `send-requisition`: checks the caller has `req.approve` at the place and the request is `approved`, renders a plain HTML email (programme name, kitchen, period, table of item, quantity, unit) in the vendor's place language, sends through the email provider, logs the message, sets status `sent`. Provider key from function secrets; a dry-run mode for local and tests that logs instead of sending. A Send button and a preview on the approved request.
**Done when:** function test in dry-run: unauthorised caller refused; not-approved request refused; success writes `outbound_message` and moves status.

### T31 Invoices with photo · medium
**Do:** Migrations for `invoice`, `invoice_line`; sync, audit, registry; `invoices` bucket and its policies. Form: vendor, number, date, total, lines (item, quantity, unit price, line total calculated), optional link to a request, photo from camera or file (resized on the device to at most 1600 px on the long side). `blob_queue` upload as in architecture §5. Option on save: "also record these as stock received", which creates receipt movements linked to the invoice.
**Done when:** Playwright: invoice with photo created offline; after sync the row exists, the image is in Storage and opens for an admin, and is refused for a chef of another kitchen.

### T32 Price check · medium
**Read:** data model §5 (flags).
**Do:** Trigger setting `flags` as specified and raising or resolving the `invoice_flag` alert. On the invoice screen: flagged lines show the standard price and the percentage over. Invoices list with a "flagged only" filter. Admin can mark `reviewed` with a note.
**Done when:** pgTAP: line 11% over standard is flagged at 10% tolerance, 9% is not; price list change on a later date does not re-flag old invoices; totals mismatch flagged; fixing the line clears the flag and resolves the alert.

---

## Phase 6: Admin and shipping

### T33 Users and assignments · medium
**Do:** Edge Function `invite-user` (needs `admin.users`): creates the auth user with a temporary password or invite link, the profile and the first assignment. Admin page: list, create, deactivate, reset password, add and remove assignments (role and place). Deactivating blocks sign-in and sync at once.
**Done when:** function tests for permission and for a duplicate email; Playwright: admin creates a chef for a kitchen, that chef signs in and reaches only that kitchen.

### T34 Places admin · medium
**Do:** Tree view of places with add, rename, move, deactivate. On a kitchen: which schools it supplies, with dates. On a school or class: enrolment with a start date (adding a new figure closes the previous one). Calendar exceptions per place. Working weekdays, time zone, currency and language at country level.
**Done when:** Playwright: admin adds a school with two classes and enrolment, links it to a kitchen; after sync the chef's entry screen shows it.

### T35 Items, prices, menus admin · easy
**Do:** CRUD pages for categories, items (unit fixed after first movement), reorder level and usage factor per kitchen or region, price list with start dates, vendors (including approving vendors typed in by chefs), menu options per country, and the settings in `app_setting`.
**Carried from T19:** a vendor a chef types on the day's screen is stored with `active = false` (migration `20261218000020`), at the level above the kitchen. Review it here: approve (set active, add its categories), edit, or reject by soft delete. `active = false` cannot tell "awaiting review" from "retired"; tell them apart by `created_by` (a chef's own insert) or add a marker if that proves too loose.
**Done when:** Playwright: admin adds an item with a price; it appears in the chef's list after sync.

### T36 Second language and second country · medium
**Read:** TR-7.
**Do:** Add one full second language file (French) to prove nothing is hard-coded, including number and date formats by locale and currency display by place. Extend the demo seed with a second country in a different time zone, currency and language. Fix whatever breaks.
**Done when:** Playwright in the second country's chef account: screen in French, today's date is that country's date, prices in its currency; a test fails if any key is missing from a language file.

### T37 Deploy and backups · medium
**Do:** `docs/deploy.md`: create the Supabase project, apply migrations, set function secrets, schedule cron jobs, create the first admin; build and deploy `app/` to Cloudflare Pages with environment variables; custom domain. A scheduled weekly export of the `invoices` bucket. A restore drill written down and carried out once against a scratch project. Security pass: confirm no table lacks row-level security (a pgTAP test that fails if any does), no service key in the app bundle, Storage bucket private.
**Done when:** a scratch deployment works end to end from the document alone; the row-level-security coverage test is in the suite.

### T38 New-project playbook and second configuration · hard
**Do:** `docs/new-project.md`: the steps to take the kit to a new client, from copying the config file to the first demo. Prove it by writing a second, different configuration, `config/clinic.example.json` (district → clinic → ward; counts `patients_seen`; stock of medical supplies; roles nurse, district officer, admin), loading it into a fresh database, and running the whole test suite against it with fixtures switched by an environment variable. List every place where the feeding programme had leaked into code and fix it.
**Done when:** the full suite passes under both configurations; the playbook's steps were followed literally to produce the second one.

### T39 App wrapper, Android first · hard
**Read:** architecture §1 (the wrapper notes) and §9. Depends on T11 and T37. Needs no developer account and no Mac. Needs Android Studio (free) installed, with an emulator or an Android phone on USB.
**Do:** Add Capacitor to `app/` with the Android project only. Per-client build settings (app id, name, icon, splash, server address) read from the client's config file, so one command builds a given client's app. The bundled web build runs inside the wrapper; the service worker and the browser install prompts from T11 are switched off there. Camera and file picking for invoice photos work through the wrapper. Sign-in session survives app restarts. Put the local store behind a small interface so it can later be moved onto the wrapper's SQLite storage without touching the modules; keep IndexedDB as the only implementation for now. A version check: the app sends its version with `sync_push`, and the server answers "update required" below a minimum set in `app_setting`, which the app shows as a blocking screen that still lets unsent entries be sent. Do not create the iOS project, signing keys or store listings; those are T40.
**Done when:** an unsigned debug build installs on an emulator or phone and passes the offline entry flow by hand (enter a day offline, close the app, reopen, go online, rows reach the server), with the steps and result written in the report; invoice photo from the camera works there; Vitest covers the version check; the browser version still passes `npm run e2e`.

### T40 Store release, both stores · hard
**Read:** architecture §1 (the wrapper notes) and §9. Depends on T39. **Waiting on the owner:** a Google Play developer account, an Apple developer account, and a Mac or a cloud build service for the iPhone build. Do not start until the owner says these exist; if only the Google account exists, do the Android half and leave the task unticked.
**Do:** Add the iOS project and make everything from T39 work there (per-client settings, camera, session, version check). Release signing for both platforms, with keys kept out of the repository. Confirm by test, not assumption, that unsent entries in the local store survive the app being closed, the phone restarting, and two weeks without opening on each platform; if the web store is not safe on either, add a SQLite implementation behind the T39 interface and say so in the report. `docs/store-release.md`: signing, building, listing text, privacy details the stores ask for, review notes with a demo account, and how to release an update.
**Done when:** a signed Android build and an iPhone build installed through each store's test channel (internal testing, TestFlight) pass the offline entry flow by hand on a real device, with the results written in `docs/store-release.md`; the browser version still passes `npm run e2e`.

---

## Phase 7: The look

Phases 0 to 6 built what the app does; nothing in them said what it should look like. This phase rebuilds every screen to the approved look. Do T41 to T43 in order first. T44 to T50 can then go in any order. T51 is last.

**Rules for every task in this phase** (they add to `CONTRIBUTING.md`):
- Read all of `docs/05-design.md` and open `docs/design/mockups.html` in a browser first.
- Change how screens look and are laid out. Do not change what they do: no change to data, sync, permissions, routes, validation or database.
- Existing tests keep passing. If a Playwright selector breaks because markup changed, fix the selector, never the assertion. Prefer selecting by role and label.
- Use only the tokens and shared parts. If a screen needs something the shared parts lack, add it to `app/src/ui/` and the gallery in the same task and say so in the report. Do not style it locally.
- Every new or changed string goes into every language file.
- **Screenshots are part of "Done when".** For each screen the task touches, save a screenshot at 390×844 (phone) and, for screens used on wide displays, 1280×800, with demo data, to `docs/design/screens/<task id>/`. Look at each one yourself and compare it with the mockup and section 7 of the design doc ("Never") before reporting. List in the report anything that still looks off.
- When a task finishes moving a file onto the tokens, remove that file from the allowlist in the palette test (T41).

### T41 Tokens, font and the palette test · medium
**Read:** design §2. Depends on T39.
**Do:** Define the tokens as Tailwind theme variables in `app/src/index.css` (look up how the installed Tailwind version declares theme variables). Bundle Atkinson Hyperlegible Next with the app as a dependency, no request to a font service, weights 400/500/600, and confirm it is in the offline precache and the wrapper build. Base styles on `body`: paper background, ink text, the font, tabular figures. Add `brand` to the client config and its schema: `name`, `accent`, `logo` (optional path). The accent reaches the app as a CSS variable at build time, with `accent-soft` derived from it; the config loader and build refuse an accent under 4.5:1 against white. Add a Vitest "palette test" that fails if any file in `app/src` uses a built-in Tailwind colour class, a hex colour or an inline colour style outside `index.css`, with an allowlist of every file that currently does. The allowlist starts full and later tasks empty it.
**Done when:** the palette test passes with the allowlist in place and fails when a `text-slate-600` is added to a file outside it; contrast check is unit-tested with one passing and one failing accent; building with the clinic example config and a different accent changes the primary button colour; `npm run e2e` still passes.

### T42 Shared parts and gallery · hard
**Read:** design §2, §4, §6. Depends on T41.
**Do:** Build every part in design §4 in `app/src/ui/`, each with its states (default, focus, disabled, error, empty, pressed) and a visible keyboard focus ring in ink. Add `lucide-react` and one `Icon` wrapper fixing size and stroke. Restyle `DataTable`, `OnlineOnly`, `PhotoButtons` and `Placeholder` to the tokens. A chart theme module for `modules/watch/Charts.tsx` to use later (colours, grid, axis text, the dashed comparison line, the red problem point). A gallery route available only in development builds showing every part in every state on one page, at phone and wide widths. Vitest for each part's behaviour (labels wired to inputs, `NumberField` keeps locale decimal input, `Dialog` traps focus and closes on Escape).
**Done when:** gallery screenshots saved at both widths; a Playwright visual check of the gallery is added with its baseline; an automated accessibility check of the gallery reports no contrast or label failures; no screen has been changed yet.

### T43 Shell and sign-in · medium
**Read:** design §3, §5 (navigation), the sign-in mockup. Depends on T42.
**Do:** Rebuild `core/Layout.tsx` (bottom bar on phones, text side bar on wide screens, grouped by what the user is allowed to see), `SyncStatus` (the plain-text states in design §3 with a status dot), `NotificationBell`, `PlacePicker`, `LanguageSwitch`, `SignIn` (as the mockup; programme name and mark from `brand`), `InstallExplainer`, `UpdatePrompt`, `UpdateRequired`, `RejectedPage`. Respect phone safe areas so the bottom bar is not under the system gesture bar in the wrapper.
**Done when:** screenshots for sign-in, the empty shell as chef, teacher, manager and admin, the rejected list with one item, the offline state, and the update-required screen; `npm run e2e` passes.

### T44 The day's entry · hard
**Read:** design §5 (entry screen), the day's entry mockup, spec §4.2. Depends on T43.
**Do:** Rebuild `modules/daily/DailyPage.tsx` and `modules/stock/StockDaySection.tsx` to the mockup: ruled school sections, class rows with faint enrolment, `NumberField`s, `TotalRow` per school, Used and Received as tabs, low-stock note in amber under the item, menu as `Choice`s, the fixed bottom area with running total, count of classes not entered, and Submit. States to design and screenshot: empty day, part-filled, submitted (read-only with Edit), editing a submitted day with the reason `Dialog`, outside the correction window, a future date, not yet sent, a day with a rejected change. `HistoryPanel` as a list of changes: who and when on one line, "from 38 to 41" on the next, the reason below.
**Done when:** screenshots of every state above at phone width, and the main state at 360 wide and at 1280; the number boxes can be filled top to bottom using only the keyboard's Next key on a phone-sized viewport; `npm run e2e` passes.

### T45 Past days and the school page · easy
**Read:** design §5 (list screen). Depends on T43.
**Do:** `modules/daily/DayList.tsx` as a list screen: date, total served, state at the right (submitted, draft, missing in red, waiting to send in amber). `modules/watch/MyPlacePage.tsx` (the teacher's page): one `Figure` for today, the chart using the chart theme, the per-class table with a `TotalRow`.
**Done when:** screenshots of both at phone width, the teacher page also at 1280; `npm run e2e` passes.

### T46 Stock screens · medium
**Read:** design §5 (list, detail, form). Depends on T43.
**Do:** `modules/stock/StockPage.tsx` (balances: item, balance, unit column, reorder note in amber, negative in red, category as tabs), `ItemLedgerView.tsx` (opening balance row, movements as dated rows with signed figures, closing balance as a `TotalRow`), `AdjustmentForm.tsx` as a form screen.
**Done when:** screenshots of balances, one item's ledger and the adjustment form at phone width, balances also at 1280; `npm run e2e` passes.

### T47 Dashboard · hard
**Read:** design §5 (dashboard), §6, the dashboard mockup. Depends on T43.
**Do:** Rebuild `modules/watch/WatchPage.tsx` and `Charts.tsx` to the mockup: `PageHeader` with the period as title and filters on the right, the `Figure` strip, the served-against-enrolment line chart with a missing day marked, schools as a ranked list with thin bars and a `TotalRow`, stock and open alerts below. The chart scale follows design §6, including the note when it does not start at zero. On phones the same content stacks in this order: figures (two per row), chart, ranked list, alerts.
**Done when:** screenshots at 1280 and at phone width, as admin and as a manager of one region, for "this month" and for a custom range with no data (the empty state); Vitest for the scale choice; `npm run e2e` passes.

### T48 Register and alerts · medium
**Read:** design §4 (`DayMark`), §5, the register in the dashboard mockup. Depends on T43.
**Do:** `modules/watch/CalendarPage.tsx`: for one kitchen a month grid of `DayMark`s with weekday heads; for admins the all-kitchens register (one row per kitchen, one mark per day, "13 of 14" at the right, red when short). Marks are tappable and labelled for screen readers ("Wednesday 16 December, missing"). `AlertsPage.tsx` and the notification list as list screens: status dot, what happened, where, how long ago, Acknowledge as a quiet button.
**Done when:** screenshots of both calendar views and the alerts page at phone width and 1280; `npm run e2e` passes.

### T49 Requests and invoices · medium
**Read:** design §5 (list, detail, form). Depends on T43.
**Do:** `modules/procurement/`: `ProcurementPage`, `RequisitionForm` (category and period first, then item rows with "in stock" and "daily use" as faint notes and a `NumberField`), `RequestDetail` (status as plain text with a dot, lines as a table, the decision note), `ApprovalsPanel` (queue as a list; detail with editable approved quantities, Approve as the one primary button, Reject as `danger` with a required note in a `Dialog`), `InvoicesPanel`, `InvoiceForm`, `InvoiceDetail` (lines with a `TotalRow`; a flagged line shows the standard price and percentage over in red under it; the photo as a thumbnail that opens full size).
**Done when:** screenshots at phone width of the request form, a submitted request, the approval detail, the invoice form and a flagged invoice, and the approvals queue at 1280; `npm run e2e` passes.

### T50 Set-up screens · medium
**Read:** design §5 (list, form, wide navigation). Depends on T43.
**Do:** `modules/admin/`: `AdminPage`, `PlacesPanel` (the tree as indented rows with the level name faint at the right; supply links, enrolment and calendar exceptions as sections on the place's detail), `ItemsPanel` (items, prices with start dates, vendors, menus, settings), and the users and assignments screens. These are used mostly on wide screens: a list on the left at 360 wide, the selected thing's detail on the right. On phones the list and detail are separate screens.
**Done when:** screenshots at 1280 of places, one place's detail, items, one user's detail; the same at phone width; `npm run e2e` passes.

### T51 Whole-app check · medium
**Read:** all of `docs/05-design.md`. Depends on T44 to T50.
**Do:** The palette test's allowlist must be empty; fix whatever is left. Walk every screen as each role in English and French at 360, 390 and 1280 wide and fix: text that overflows or is cut, anything tappable under 48 high on phones, missing focus rings, any "Never" item from design §7, any screen that styles its own button or input. Run the automated accessibility check on every route. Check the wrapper build on the Android emulator: font present offline, safe areas, keyboard not covering the focused field. Save a final set of screenshots of every screen to `docs/design/screens/final/` with an `index.md` listing them, for the owner to review.
**Done when:** palette test passes with an empty allowlist; accessibility check reports no contrast, label or focus failures; `npm test` and `npm run e2e` pass; the final screenshot set and its index exist.

---

## Phase 8: Fixes after the look

Found by the owner's review of `docs/design/screens/final/` on 2026-12-20. The Phase 7 rules still apply: read `docs/05-design.md`, change looks and layout only unless the task says otherwise, use tokens and shared parts, put strings in every language, and save before and after screenshots at 390×844 and 1280×800 to `docs/design/screens/<task id>/`. T52 to T54 can go in any order. T55 is last.

### T52 Top bar · medium
**Read:** design §5 (shell, wide navigation); `docs/design/screens/final/admin-dashboard-390.png`, `chef-daily-390.png`, `manager-calendar-1280.png`. Depends on T43.
**Do:** In `core/Layout.tsx`: take the language picker out of the top bar. It stays on sign-in and moves to the "More" screen on phones and to the foot of the side navigation on wide screens. The phone top bar is then one row at every role: the place (a picker only when the user has more than one place, plain text otherwise) on the left, sync status under or beside it, bell and sign-out on the right. Where a page has its own place picker (calendar, stock, dashboard scope), there must not be two pickers showing the same choice: the page uses the top bar's place and keeps a picker of its own only when it chooses something different (a scope or a child place), with a label that says what.
**Done when:** screenshots at 390 as chef, manager and admin show a one-row top bar no taller than 56; at 1280 the calendar shows the place once; a test changes language from "More" and from the side navigation and the screen's text changes; `npm test` and `npm run e2e` pass.

### T53 One way to write dates · medium
**Read:** design §3 (words, numbers). Depends on T42.
**Do:** Add date helpers to `core` (one file): a day ("Sunday, December 20"), a short day ("Dec 20"), a range ("Dec 20 to 26", "Dec 28 to Jan 3"), a month ("December 2026") and a time, all taking the language and the place's timezone. Replace every place a screen formats a date itself or prints a stored date as it is (for example the period on a request, `RequestDetail`) with these helpers. Exports and file names keep ISO dates. Add a test like the palette test that fails when a file in `modules/` calls `toLocaleDateString`, `Intl.DateTimeFormat` or prints an ISO date directly.
**Done when:** unit tests for each helper in English and French, including a range across a month end and a year end; the new test passes with no exceptions listed; a screenshot of a request's detail shows its period in words; `npm test` and `npm run e2e` pass.

### T54 Stock in the day's entry · medium
**Read:** design §5 (the day's entry); `docs/design/mockups.html` (first screen, "Used today"); spec for DE-4 to DE-6; `docs/design/screens/final/chef-daily-390.png`. Depends on T44.
**Do:** In the mockup "Used today" lists each item the kitchen holds as a row: name, "left after" faint under it, a `NumberField` and the unit, with a low-stock row in amber. The final screenshot shows only a search box. Find out why with a kitchen that has stock in the demo data. If the rows are missing, build them: items with a balance at this kitchen listed first without searching, the search box under them for anything else, "left after" updating as the number changes. "Received today" follows the same pattern. If the rows are there and the screenshot's kitchen simply had no stock, change nothing in the screen, say so in the report, and add an e2e test that proves the rows show. This task may change behaviour in `modules/daily` if the rows are missing; it reads the local store only.
**Done when:** an e2e test opens the day's entry for a kitchen with stock and sees an item row with its balance without typing in the search box; entering a quantity changes "left after"; screenshots at 390 of both tabs; `npm test` and `npm run e2e` pass.

### T55 Clean data and a final set worth reviewing · medium
**Read:** `docs/design/screens/final/index.md`; `app/e2e/whole-app.spec.ts`; `app/e2e/users.spec.ts`. Depends on T52 to T54.
**Do:** Two faults in the final screenshots. First, leftovers: tests leave users behind ("E2E Field user" appears three times in the users list). Make the e2e run start from the demo data every time (reset before the run, or each test removes what it made), so a second run leaves the same rows as the first. Second, emptiness: the set was taken on a Sunday, so the dashboard chart, the school list and the stock list say "Nothing in this range". Fix the clock for the screenshot run to a working day in the middle of the demo data, so every screen is shown with figures. Keep one empty-state screenshot per screen that has an empty state, named `-empty`. Retake the whole final set after T52 to T54 and rewrite `index.md`.
**Done when:** `npm run e2e` run twice in a row leaves the users list identical; the final dashboard screenshots at 390 and 1280 show the chart, the school list and stock with data; no screenshot in the final set shows a test user; `index.md` lists every file in the folder; `npm test` passes.

### T56 Last small things · medium
**Read:** design §2 and §5 (shell, the day's entry); `docs/design/screens/final/admin-dashboard-390.png` and `chef-daily-390.png`; `app/e2e/whole-app.spec.ts`. Depends on T55.
**Do:** Five small faults. Check each against the current app first; one that is already fixed needs only a line in the report.
1. The place name is cut in the phone top bar for a user with several places ("Kitchen · Kitche"). The picker takes the width left after the bell and sign-out, shows the place's name without its level word when the full text does not fit, and ends in an ellipsis only as a last resort. The sync status goes under it, as it does for a one-place user.
2. The date title on the day's entry wraps to two lines at phone width ("Wednesday, December 16"). Use the short weekday and month from `core/dates.ts` below 480 wide ("Wed, Dec 16"), and the long form above. Add the helper there if it is missing; do not format in the screen.
3. A final screenshot shows a test's own text ("E2E dashboard screenshots" in the Note box). Text that tests type into records which later appear in screenshots must read like real use, or the record is made without a note.
4. The demo data gives a kitchen negative cabbage stock. Fix the demo seed so every balance is zero or more on every day of the seeded month (receive before use). Do not change the stock rules.
5. Every `npm run e2e` rewrites the old per-task screenshots in `docs/design/screens/T42` to `T54`, so the folder always shows changes. Only the whole-app run writes pictures, and only to `final/`; the other specs write nowhere unless an environment variable asks for it (say which in `app/README` or the e2e readme).
**Done when:** screenshots at 360 and 390 as admin show the place name whole or shortened without a cut word; the day's entry title is one line at 360 and 390 in English and French; a test fails if any demo balance is negative on any seeded day; `npm run e2e` run on a clean checkout leaves `git status` showing changes only under `docs/design/screens/final/`, and a second run leaves none; `npm test` passes.

### T57 History reads audit by row id · small
**Read:** `docs/03-data-model.md` (audit_log, count_line); `app/src/modules/daily/HistoryPanel.tsx`; the migration that defines the `audit_log_read` policy. Depends on T56.
**Found by:** T56. The day's History panel took 8.5 s as an app user at about 18.7k audit rows (12 ms as postgres), so `day-entry-screens.spec.ts` times out once a dev database has had several full e2e runs. The `->>` jsonb filters are not leakproof, so Postgres runs the policy's `can()` on every daily_report and count_line audit row before they apply; only `table_name` reaches the index.
**Do:** In `HistoryPanel`, replace the `.or(row_id…, new_row->>report_id…, old_row->>report_id…)` query: read the ids of the report's `count_line` rows (soft-deleted included), then read `audit_log` with `.in('table_name', ['daily_report','count_line']).in('row_id', [reportId, ...lineIds]).order('at')`. No jsonb predicate against `audit_log` from the app. No migration. History of a line that was hard-deleted is not found; the app only soft-deletes.
**Done when:** a Vitest test shows the panel builds the row-id query and still shows the history of a soft-deleted line; a pgTAP test shows a user with `daily.view` at the place gets the report's and its lines' audit rows (soft-deleted line included) through the row-id query and a user without reach gets none; `EXPLAIN` as `authenticated` shows an index scan on `audit_log_row_idx` with no thousands of "Rows Removed by Filter"; `tests/day-entry-screens.spec.ts` passes with at least 20k `audit_log` rows; `npm test` and `npm run e2e` pass.

### T58 Figures line up · small
**Read:** `docs/05-design.md`. Depends on T57.
**Found by:** a review of the final screenshots on 2026-12-23.
**Do:**
1. The stock ledger is a ruled table with Date, Movement, In, Out and Balance; the date sits under the movement on phones. Every figure on the page has the same number of decimals, and the unit is said once, in the subtitle.
2. Chart labels stand where no line, target or other label runs through them.
3. The unit after a `NumberField` has a column of one width, so the boxes of a list line up.
4. On wide screens: the place and sync status start at the page edge; the dashboard filters share one bottom line; the calendar month is ruled by week with the day's number beside its mark; the language choice in the side bar is the 36 high size.
**Done when:** a Vitest test shows the ledger's columns and decimals; a Vitest test shows a chart label clear of the lines around a low day near the axis; screenshots at 390 and 1280 show the above; `npm test` and `npm run e2e` pass.

### T59 Close a sent request · small
**Read:** `docs/03-data-model.md` section 5; `app/src/modules/procurement/ApprovalsPanel.tsx`. Depends on T58.
**Found by:** drawing the request steps on 2026-12-30. The database allows `sent → closed`, but nothing in the app made the move, so a sent request stayed sent.
**Do:** Approvals lists the sent requests of the places the approver decides for, longest wait first. One opens on what was ordered and from whom, with a Close request button. Recording an invoice does not close a request: a delivery can come in parts. No migration.
**Done when:** Vitest tests show the list, the queued status change and the screen closing a request; an e2e test closes a sent request and reads `closed` from the server; `npm test` and `npm run e2e` pass.

---

## Requirement coverage

| Source | Tasks |
|---|---|
| DE-1, DE-2, DE-3 | T14 |
| DE-4, DE-5, DE-6 | T17, T19 |
| DE-7, DE-8 | T05, T13, T15 |
| DE-9 | T08–T12 |
| SM-1, SM-2, SM-3 | T18, T20 |
| SM-4 | T03, T13, T18 |
| SM-5 | T22 |
| FM-1, FM-2, FM-3 | T21, T23 |
| FM-4 | T22, T25 |
| FM-5 | T24 |
| PR-1, PR-2, PR-3 | T28 |
| PR-4 | T27, T29 |
| PR-5 | T30 |
| AD-1 to AD-5 | T21, T23 |
| AD-6 | T23, T26 |
| UA-1 to UA-5 | T04, T26 (teacher page), T33, T34, T35 |
| UA-6 | T05, T15 |
| TR-1 | T11, T39, T40 |
| TR-2 | T14, T19, T41 to T51 |
| TR-3, TR-4 | T08–T12, T16 |
| TR-5 | T04, T37 |
| TR-6 | T26 |
| TR-7 | T36 |
| TR-8 | T13, T14, T35 |
| TR-9 | T17, T35 |
| TR-10 | T31 |
| TR-11 | T32 |
