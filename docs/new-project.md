# New project playbook

How to take the kit to a new client: from copying the configuration file to the first demo on a laptop. Going live afterwards is `docs/deploy.md`.

The kit holds no programme in its code. A programme is two files in `config/`:

| File | What it is | Who reads it |
|---|---|---|
| `<name>.json` (or `<name>.example.json`) | the configuration: level names and nesting, roles, what is counted, item categories, units, settings | `supabase/seed/load-config.ts` writes it into the configuration tables; the app build takes its `name` |
| `<name>.demo.json` | demo data for that configuration: places, links, targets, items with prices, one user per persona, and the names the end-to-end tests pick | `supabase/seed/seed-demo.ts`; the end-to-end and function tests |

One environment variable, `FIELDMIS_CONFIG`, says which programme a command works on: a name (`clinic` finds `config/clinic.example.json`, else `config/clinic.json`) or a path. Unset, it is `feeding`. `config/project.ts` is the only place that resolves it.

Two worked examples ship with the kit, and the playbook below was followed to make and test the second:

| | `feeding` | `clinic` |
|---|---|---|
| Levels | country > region > kitchen; region > school > class | district > clinic > ward |
| Reporting place (holds stock, reports daily) | kitchen | clinic |
| Counted at | class (and school) | ward |
| How counted places reach the reporting place | beside it: the kitchen **supplies** schools (`place_link`) | beneath it: wards are children of the clinic, no links |
| Count | `meals_served` against `enrolment` | `patients_seen` against `daily_capacity` |
| Roles | head chef, teacher, programme manager, admin | nurse, district officer, admin |
| Stock | veggies, charcoal, dry stock | medicines, dressings, consumables |

Commands below are for PowerShell, with the bash form where it differs. Run them from the repository root.

## 1. Before you start

- Node 22 or later; `npm ci` once in the root and once in `app/`.
- Docker running (the local Supabase stack runs in it).
- `npx playwright install chromium` once, in `app/`, for the end-to-end tests.

## 2. Name the programme

Pick a short lower-case name for the client, say `acme`. It names the files and is what `FIELDMIS_CONFIG` takes.

## 3. Write the configuration file

Copy the example whose shape is closer: `feeding` if the counted places are separate sites that a hub serves, `clinic` if they sit inside the reporting place.

```powershell
Copy-Item config/clinic.example.json config/acme.json
```

Edit `config/acme.json`. The schema is `config/config.schema.json`; the loader also checks what a schema cannot, and lists every problem at once.

- **`name`**: the programme's name. It is the app's name on the phone's home screen and in the requisition email.
- **`place_types`**: the levels, top first. Exactly one has `parent_type_key: null`.
  - The level that enters the day gets `reports_daily: true` and, if it keeps stock, `holds_stock: true`.
  - The levels whose figures are entered get `counted: true`. They sit either **beneath** the reporting level (a ward under a clinic) or **beside** it under a common parent, reached through a `supplies` link (a school a kitchen serves). Both work; a programme may use both.
  - `label` is what users see. The level's key is never shown.
- **`roles`**: `key`, `label`, and permissions from the fixed list in `docs/03-data-model.md` section 2. The menu follows permissions, not role names. Keep an `admin` with every permission: the admin screens need it.
- **`metrics`**: what is counted each day. `counted_type_key` must be a counted level. `target_key` is optional: it names the dated figure each counted place is measured against (`enrolment`, `daily_capacity`); the admin enters those figures on the place. The first active metric by `sort` is the one the dashboard and the usage alert use.
- **`item_categories`**, **`units`**: the stock lists.
- **`settings`**: `correction_window_days`, `entry_cutoff_time` (at the place's time zone), `price_tolerance` (0.05 is 5 %), `default_high_usage_factor`, `languages`.

Words: nothing in the configuration needs a code change. Level names, role names and the metric come from the database; every other word on screen is in `app/src/locales/<language>.json`. A language not yet there is a full copy of `en.json`, translated; `app/src/core/locales.test.ts` fails on any missing or extra key.

Time zone, currency and language are not in this file: they are set on the top-level places (step 4, and later in Admin > Places).

## 4. Write the demo data

Copy the demo file of the example you started from, with the same name as the configuration:

```powershell
Copy-Item config/clinic.demo.json config/acme.demo.json
```

Edit `config/acme.demo.json`. `config/project.ts` (`readDemo`) checks it when it is read and names every unknown key.

- **`places`**: every place, each with a `key` of your choosing (it fixes the place's id, so keep it once used), its `type` (a `place_types` key), its `parent` key, `name`, `code`. Top-level places also carry `timezone`, `currency_code`, `locale` and `working_weekdays`. Make **two** top-level places with different time zones, currencies and languages: the tests check that each user sees their own place's day, money and words.
- **`links`**: `from` supplies `to`, from `valid_from`. Empty when counted places sit beneath the reporting place.
- **`targets`**: a figure per counted place under the metric's `target_key`.
- **`items`**: name, category key, unit code and a price at one or more places; the price's currency is the place's.
- **`users`**: one per persona, by these names, because the tests sign in by persona:
  - `field`: enters the day at a reporting place in the first top-level place.
  - `field2`: the same, at a reporting place in the second top-level place.
  - `manager`: watches part of the tree (`watch.view`), not all of it.
  - `admin`: every permission, assigned at **every** top-level place.
  - `viewer` (optional): read only at a counted place. Leave it out if the programme has no such role; the one test that needs it is then skipped and says so.
  - `login` becomes `<login>@users.invalid`. Passwords are made by the seed and written to `.env.local`.
- **`e2e`**: names the tests pick:
  - `other_reporting_place`: another reporting place under the same top-level place, that `field` does not reach.
  - `category`: a category key with at least two items priced at both top-level places.
  - `usage_item`, `adjust_item`: item names.
  - `new_item`: a category key and unit code for the item the admin adds.
  - `dashboard`: `mine` is a place `manager` reaches, `other` one they do not, and `other_places` names under `other` that must not show for them.
  - `second_currency_shown`: a regular expression for how the second top-level place's currency is written in its language (`F ?CFP|XPF` for the CFP franc in French).

## 5. Start a fresh local database

```powershell
npx supabase start
npx supabase db reset
```

In a second terminal, and left running, serve the Edge Functions (the admin's "New user" and the vendor email call them):

```powershell
npx supabase functions serve
```

## 6. Run the database tests

```powershell
npm run db:test
```

Run them now, on the empty database: each test file builds its own places, roles and metrics in a transaction it rolls back, and they would collide with a loaded configuration. `supabase/tests/029_clinic_shape.test.sql` builds the clinic's shape (counted places beneath the reporting place, no links); the others build the feeding programme's.

## 7. Load the configuration and the demo data

```powershell
$env:FIELDMIS_CONFIG = 'acme'
npm run seed
npm run seed:check
npm run alerts:now
```

(bash: `export FIELDMIS_CONFIG=acme` first.)

`npm run seed` loads `config/acme.json` and then `config/acme.demo.json`. It writes the demo logins to `.env.local` as `DEMO_FIELD_EMAIL`, `DEMO_FIELD_PASSWORD` and so on, with `DEMO_PROJECT=acme`. `seed:check` signs in as each demo user and prints what they reach; every line must start with `ok`. `alerts:now` raises the missing-day alerts the scheduled job would raise within 30 minutes; one end-to-end test needs one.

Keep `FIELDMIS_CONFIG` set in this terminal for the next two steps. The end-to-end tests refuse to run when `DEMO_PROJECT` names another programme than `FIELDMIS_CONFIG`.

## 8. Run the rest of the suite

```powershell
npm test
npm run fn:test
npm run e2e
```

`npm test` is the app's unit tests; they hold their own fixtures and include both examples' role menus. `fn:test` runs the two Edge Functions against the local database as the demo users. `e2e` builds the app and drives it in a browser as the demo users (about two minutes).

`npm run e2e` passes only on the state steps 5 and 7 leave: a fresh reset, the seed, `alerts:now`, and the Edge Functions answering. To get back to that state in one go at any later time (after the database tests, or a day's work on the data), with `FIELDMIS_CONFIG` set:

```powershell
npm run e2e:prepare
npm run e2e
```

or `npm run e2e:full` for both. `e2e:prepare` resets the local database, loads the configuration and the demo data, raises the alerts, starts the Edge Functions container if it is stopped (after `npx supabase start` it often is: `npx supabase status` lists it under "Stopped services") and waits until the functions answer. Without it, the alerts and users tests fail in ways that look like bugs in the app.

The database tests need the opposite, an empty database, so the two suites cannot share one state: `npm run db:test:fresh` resets and runs them, and `npm run e2e:prepare` is needed again before the next end-to-end run.

If something fails, it is either the demo file (a name in `e2e` that is not in `places` or `items`, a category with fewer than two items) or a place where a programme's words or shape are still written in code. For the second, see the list at the end.

## 9. The first demo

```powershell
npm run dev
```

Open the address it prints and sign in with a login and password from `.env.local`: `field` to show the day's entry, `manager` for the dashboard, `admin` for the admin screens. The French (or other second-language) user shows the second top-level place.

For a client's own icons, replace `app/public/icons/icon-192.png` and `icon-512.png`.

### On an Android phone or emulator

With `JAVA_HOME` (Android Studio's `jbr` folder will do) and `ANDROID_HOME` set, and a phone or emulator connected:

```powershell
npm run android -- acme --install
```

The configuration's `app.server_url` must be `http://127.0.0.1:54321` for the local database, not `localhost`: inside the wrapper the app itself is served at `https://localhost`. That address is the phone's own, so the phone has to be given a way to this computer. `--install` opens it; by hand it is:

```powershell
adb reverse tcp:54321 tcp:54321
```

The tunnel is gone after the adb server restarts; run the line again. `adb reverse --list` shows whether it is there.

**Testing offline.** Removing the tunnel is not enough. Connections the app already holds keep working, so the app still reaches the server and an offline test passes without having been offline (seen on 2026-12-21: 20 seconds after `adb reverse --remove`, the app still got an answer). Restart the adb server as well, then check before trusting the test:

```powershell
adb reverse --remove tcp:54321
adb kill-server
adb start-server
adb reverse --list        # must print nothing
```

After that the app shows its entries as not sent, and nothing new appears on the server. Airplane mode alone is not a test either: the app then shows itself as offline, but the tunnel does not go through the phone's network and still carries requests to the server. To go back online, run `adb reverse tcp:54321 tcp:54321` again; the app sends what is waiting at its next sync (on the next change, or within five minutes).

## 10. Going live

`docs/deploy.md`, with `config/acme.json` as the client's configuration file. Do not load the demo file into a real project: `npm run seed` refuses an address that is not local, on purpose.

## 11. Switching back

The local database holds one programme at a time. To go back to another:

```powershell
npx supabase db reset
npm run db:test
$env:FIELDMIS_CONFIG = 'feeding'
npm run seed
npm run alerts:now
```

---

## Where the feeding programme had leaked into the code (T38)

Found by writing the clinic programme and running everything against it. Each is fixed; the test that now covers it is named.

**Behaviour: broke or would have broken another programme**

1. `count_summary(..., p_group)` took only `none | kitchen | school | class`, the feeding programme's level keys, while the dashboard passes the keys it reads from `place_type`. Any other programme's dashboard bars failed with "unknown group". Now `p_group` is `none`, a reporting level or a counted level. Migration `20261218000032_config_neutral.sql`; `029_clinic_shape.test.sql`.
2. The server refused a count line unless its place was reached through a `supplies` link, so a clinic's wards (beneath the clinic) were all refused as `not_supplied`. A line may now also point at a counted place beneath the report's place, the same two ways `can()` reaches a place. Same migration; `029_clinic_shape.test.sql`.
3. The day's entry screen listed only places the reporting place supplies, so a nurse would have had no boxes at all. It now lists the counted places beneath the reporting place first, then the supplied ones. `app/src/modules/daily/dailyForm.ts` (`buildGroups`); `dailyForm.test.ts`.
4. The admin's target figure on a counted place was written and read under the fixed key `enrolment`. It now uses the first active metric's `target_key`, and the block is hidden when no metric has one. `app/src/modules/admin/places.ts` (`planTarget`, `loadPlaces`); `places.test.ts`.
5. The demo seed built the feeding programme in code (kitchens, schools, classes, vegetables, the chef). It now reads `config/<name>.demo.json`. `supabase/seed/seed-demo.ts`; the whole suite under `FIELDMIS_CONFIG=clinic`.
6. The end-to-end and function tests looked for "Kitchen 1", "Veggies", "Demoland", "School 4", `head_chef`, KES and Nairobi time, and signed in as chef and teacher. They now take every name from the demo file and sign in by persona. `app/e2e/*.spec.ts`, `app/e2e/fixture.ts`, `supabase/functions/*/handler.test.ts`.
7. `useCan.test.tsx` read `config/feeding.example.json` by path. It now checks the menu for both examples' roles.

**Words and names: no wrong behaviour, but the programme showed through**

8. Screen text said "Enrolled", "Of enrolment", "Enrolment", "Current enrolment" (the day's screen, the dashboard tile, the admin's place), and "typed in by a chef", "Days a chef may still change" (admin items). Now "Target" and neutral wording, in English and French.
9. `count_vs_target` returned `school_id` and `class_id`; now `top_id` and `place_id`. The dashboard's `percentOfEnrolment` is `percentOfTarget`.
10. The read-only page was `myschool` / `MySchoolPage`; now `myplace` / `MyPlacePage` (its title was already the level's label from the database).
11. The daily module called the reporting place `kitchenId` throughout; now `reportPlaceId`. One comment in `admin/items.ts` said "enrolment".

Left as they are, on purpose: the `supplies` link kind (part of the data model, and a programme need not use it), the feeding words inside test fixtures and in already committed migrations' comments (migrations are never edited), and `docs/00-source-requirements.md`, the feeding programme's own brief.
