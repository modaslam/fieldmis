# Architecture

## 1. Approaches considered

### How generic

| | A. Configurable kit (chosen) | B. Form builder | C. Configure an existing platform |
|---|---|---|---|
| What it is | Fixed tables and screens for six things; names, levels, roles, counts, items and thresholds are data | Admin defines forms and fields; data stored as loose key-value or JSON | DHIS2, KoboToolbox or ODK for entry, Metabase for dashboards, ERPNext for stock |
| Good | Stock sums and access rules are plain SQL that can be tested. Small enough to build and check task by task | Covers any survey | Fastest to a first demo of pure data collection. Free. |
| Bad | A need outside the six things is new code | Stock ledger, approvals and alerts cannot be generic, so they get written anyway, on top of a harder data layer. Reports over loose data are slow to write and to run | Three tools glued together. Stock ledger tied to daily entry, the approval flow and a one-screen day for a cook all fight the tools. Nothing to own or resell |

A is chosen. C stays worth a look at the start of each bid: if a client only needs forms and charts, quote Kobo plus Metabase and do not use this kit.

### How it reaches phones and Windows

| | Installable web app (chosen) | Flutter or React Native | Web app in a Capacitor wrapper |
|---|---|---|---|
| Good | One codebase for Android, iPhone and Windows. No store review. Update by deploying | Best offline storage and background sync | Store listing with the same code |
| Bad | On iPhone, sync only runs while the app is open, and the app must be added to the home screen for its storage to be safe from clean-up | Windows needs separate work. Two skill sets. Slower to build | Extra build and signing chores |

The first and third are used together: the web app is the product, and the same build is wrapped with Capacitor for the Play Store and App Store (Android in T39, iPhone and both releases in T40). Windows keeps the browser-installed version.

What the wrapper brings with it:
- An Apple developer account and a Google Play developer account per publisher, each with a fee. Whether apps are published under the client's account or one's own is decided per client.
- The iPhone build needs a Mac or a cloud build service. It cannot be produced on Windows alone.
- Store review takes days and can refuse an app. Because each client has their own deployment, each client is a separate store listing with its own name, icon and server address baked in at build time.
- A web deploy no longer reaches store users by itself if the wrapper bundles the app. The wrapper therefore loads the bundled copy and the database functions stay backward compatible for at least one earlier app version.

### How offline sync works

| | Own outbox over IndexedDB (chosen) | PowerSync or ElectricSQL |
|---|---|---|
| Good | No extra service, no extra cost per client. Easy to reason about: a list of changes waiting to be sent | Sync is solved by someone else, including partial replication |
| Bad | We write and test it. Conflict handling is simple last-write-wins | Another hosted service or container per client, its own rules language, version churn |

Own outbox is chosen because the data makes it safe: one chef writes one kitchen's day. Two people editing the same row at once is rare, and when it happens the audit log holds both versions. If a later client has many people editing shared rows offline, revisit.

## 2. Stack

| Layer | Choice | Why |
|---|---|---|
| Database, auth, files | Supabase (Postgres, Auth, Storage) | Access rules live in the database as row-level security, so no screen or API bug can leak another kitchen's rows. Daily backups come with it. |
| Server logic | SQL functions and triggers; Supabase Edge Functions only for email and scheduled jobs | Keeps one place for rules. No separate API server to host |
| Scheduling | `pg_cron` | Missing-entry and alert checks |
| Web app | React + TypeScript + Vite, `vite-plugin-pwa` | Widely known, with a mature toolchain |
| Local storage | Dexie over IndexedDB | Offline copy and outbox |
| Server state | TanStack Query for online-only screens (dashboard, admin) | Caching and refetching without hand-written state |
| Screens | Tailwind + a small set of own components | Few screens; big touch targets matter more than a component library |
| Charts | Own SVG components (`modules/watch/Charts.tsx`) | One line chart and one ranked list, drawn to the design's rules |
| Languages | i18next, JSON files per language | TR-7 |
| Export | SheetJS for XLSX, plain CSV writer | TR-6 |
| Hosting | Cloudflare Pages | Static hosting with custom domains; deploys from a folder or from Git |
| Email | Resend (or any SMTP API) from an Edge Function | PR-5 |
| Tests | pgTAP for database rules, Vitest for app logic, Playwright for whole flows, offline included | Each rule is tested where it lives |

Versions are pinned in `package.json` and `app/package.json`. Read the current documentation of a library before using it (see `CONTRIBUTING.md`).

## 3. Shape

```
 Phone / PC browser (installed web app)
 ┌──────────────────────────────────────────┐
 │ Screens                                  │
 │   field screens ──► local store (Dexie)  │   field screens never call the
 │                        │   ▲             │   server directly
 │                     outbox │ pull        │
 │   online screens ──────┼───┼──────────┐  │   dashboard, admin, approvals
 └────────────────────────┼───┼──────────┼──┘
                          ▼   │          ▼
 Supabase ┌───────────────────────────────────┐
          │ sync_push()   sync_pull()   report functions
          │ tables + row-level security + audit triggers
          │ pg_cron ► alerts, missing days
          │ Edge Functions ► email, invites
          │ Storage ► invoice photos
          └───────────────────────────────────┘
```

Two kinds of screen:

- **Field screens** (the day's entry, stock, requisition draft, own history). Read and write the local store only. Work with no connection.
- **Online screens** (dashboard, calendars, approvals, admin). Call the server. They read through report functions and plain selects, and write by calling `sync_push` directly with one mutation, so permission checks, reasons and audit work the same way as for field writes. Show a plain "needs connection" state when offline. TR-4 asks for offline viewing: the field user's own last 60 days are in the local store and viewable offline; programme-wide dashboards are not.

## 4. Code layout

```
fieldmis/
  CONTRIBUTING.md           rules for contributors
  docs/                     these documents
  config/
    project.ts              which programme a command works on (FIELDMIS_CONFIG)
    feeding.example.json    the feeding programme as configuration
    feeding.demo.json       its demo data, which the tests run against
    clinic.example.json     a second programme (district > clinic > ward), proving the first is not in the code
    clinic.demo.json        its demo data
  supabase/
    migrations/             one numbered SQL file per task
    functions/              edge functions: send-requisition, invite-user
    tests/                  pgTAP
    seed/                   load-config script, demo data
  app/
    src/
      core/                 auth, places, permissions, i18n, layout
      sync/                 local store, outbox, pull, status
      modules/
        daily/              the day's entry, corrections, history
        stock/              balances, ledger
        procurement/        requisitions, approvals, invoices
        watch/              dashboard, calendar, alerts, export
        admin/              users, places, items, prices, menus
      ui/                   shared components
    e2e/                    Playwright
```

A module may import from `core`, `sync` and `ui`, never from another module. That is what keeps a later project able to drop procurement or add a new module.

## 5. Sync, exactly

One sync, from a change on a field screen to an up-to-date local store. The paragraphs below give the rules for each step.

```mermaid
sequenceDiagram
    participant Screen as Field screen
    participant Store as Local store and outbox
    participant Sync as Sync loop
    participant Server as Supabase

    Screen->>Store: write row and outbox record (one transaction)
    Store-->>Screen: saved, with or without a connection
    Note over Sync: on start, back online,<br/>after a write, every 5 minutes

    loop until no pending record is left, up to 50 at a time
        Sync->>Store: read pending records, oldest first
        Sync->>Server: sync_push(mutations, app version)
        Note right of Server: per record: already seen?<br/>permission and rules, apply, audit
        alt applied
            Server-->>Sync: applied, or overwrote
            Sync->>Store: remove the record
        else refused
            Server-->>Sync: rejected, with a reason
            Sync->>Store: keep the record for the user to see
        end
    end

    Sync->>Server: upload photos of invoices already sent
    loop until there is nothing more
        Sync->>Server: sync_pull(cursors)
        Server-->>Sync: changed rows and new cursors
        Sync->>Store: store rows, unsent changes stay on top
    end
    Sync->>Server: sync_ids
    Server-->>Sync: ids and versions the user may keep
    Sync->>Store: drop rows now out of reach
    Sync->>Server: sync_rows for rows missing or out of date
    Server-->>Sync: those rows
    Sync->>Store: store them
```

**Identity.** Every row the app can create gets its id (UUID v4) on the device. The same change sent twice is harmless.

**Outbox.** Each local write also appends one record to the outbox: `{mutation_id, table, op: upsert|delete, row, base_version, reason, created_at}`. Local write and outbox append happen in one IndexedDB transaction.

**Push.** When online, the app sends outbox records oldest first, in batches of up to 50, to the SQL function `sync_push(mutations jsonb)`. For each record the function:
1. Skips it if `mutation_id` is already in `sync_mutation` and returns the stored result.
2. Checks the caller's permission for that table and place. Refusal is a result (`rejected`, with a reason), not an error, so one bad record does not block the rest.
3. Applies it. If the row's server `version` is greater than `base_version`, the incoming change still wins (last write wins) and the result is marked `overwrote`. The audit trigger has both versions.
4. Records the result in `sync_mutation`.

The app removes acknowledged records. A `rejected` record stays visible to the user with its reason and a discard button.

**Pull.** `sync_pull(cursors jsonb)` returns, per table, rows the caller may see with `updated_at` greater than the cursor, including soft-deleted ones, capped per call, plus new cursors. Reference tables are pulled whole on first run. Transaction tables are limited to the user's reach and the last 60 days.

**When.** On app start, on regaining connection, after each local write (debounced), and every 5 minutes while open. No reliance on background sync, because iPhone does not offer it.

**Deletes** are soft (`deleted_at`). Nothing is removed from the server by the app.

**Clock.** `updated_at` and `version` are set by the server only. Device time is used for nothing but display, since field phones are often wrong.

**Photos.** Invoice images are stored as blobs in the local store with their own queue, uploaded to Storage when online, then the invoice row is updated with the path.

## 6. Access

- Sign-in by email and password. A user with no email gets a login name from the admin, which the app turns into a made-up address (`<name>@users.invalid`) behind the scenes, so no SMS provider is needed. Admin creates users and resets passwords; there is no public sign-up and no self-service reset for login-name users.
- A permission is a fixed string known to the code (`daily.enter`, `daily.correct`, `daily.view`, `stock.view`, `req.create`, `req.approve`, `invoice.manage`, `watch.view`, `admin.users`, `admin.places`, `admin.items`). The full list is in the data model.
- A role is a named set of permissions, stored as data.
- An assignment gives a user a role at a place. It reaches that place, everything beneath it, and for a stock-holding place the places it serves.
- One SQL function, `can(permission, place_id)`, answers every access question. Every row-level security policy calls it. Screens call the same answer (pulled as a list) only to hide what would be refused anyway.

## 7. Configuration

A project is described by one JSON file (`config/<client>.json`): level names and their nesting, roles and their permissions, counts, item categories, units, alert thresholds, correction window, working days, cut-off time, languages. `supabase/seed/load-config` writes it into the configuration tables. After that the admin screens edit the same tables. The feeding programme ships as `feeding.example.json` and is the configuration all tests run against.

Words shown to users (the label for "kitchen") come from configuration and translation files, never from code.

## 8. Deployment

One Supabase project and one Cloudflare Pages site per client, in a region near the client. Migrations applied with the Supabase CLI. Daily database backups are Supabase's; the deploy task adds a weekly export of Storage. The `docs/new-project.md` playbook lists the steps to stand up a new client, from the configuration file to the first demo.

## 9. Known limits

- In the browser version on iPhone the app must be added to the home screen. Otherwise Safari may clear its storage after a period of no use, and unsent entries with it. The app shows a blocking reminder on iPhone until installed. How storage behaves inside the iPhone store app is checked in T40.
- Unsent data lives only on the device. A lost phone loses what had not synced. The sync mark and a "last sent" time are always visible for this reason.
- Last-write-wins can discard a concurrent edit from view. It is never lost from the audit log.
- The first sign-in on a device needs a connection.
