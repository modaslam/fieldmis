# Data model

Postgres (Supabase). Table and column names here are the names to use in migrations.

The main tables and how they link. To keep it readable, some links are left out: request and invoice lines also point to an item, requests and stock movements can point to a vendor, a movement can point to an invoice, and a count line has a place of its own. Settings, prices, targets, supply links, alerts and the plumbing tables are left out too. Every table is described in its section below.

```mermaid
erDiagram
    profile ||--o{ assignment : "has"
    role ||--o{ assignment : "gives"
    place ||--o{ assignment : "at"
    place |o--o{ place : "above"

    place ||--o{ daily_report : "reports"
    place ||--o{ stock_movement : "holds"
    place ||--o{ requisition : "asks"
    place ||--o{ invoice : "receives"

    daily_report ||--o{ count_line : "has"
    daily_report |o--o{ stock_movement : "records"
    item ||--o{ stock_movement : "moves"
    requisition ||--o{ requisition_line : "has"
    requisition |o--o{ invoice : "leads to"
    vendor ||--o{ invoice : "sends"
    invoice ||--o{ invoice_line : "has"
```

## 1. Rules for every table

- Primary key `id uuid`, generated on the device for anything the app creates. Lookup tables keyed by a short text `key` say so below.
- **Synced tables** (marked S) also carry:
  - `created_at timestamptz default now()`, `created_by uuid`
  - `updated_at timestamptz`, `updated_by uuid`, `version int`: set by one shared trigger on every insert and update. The app never sets them.
  - `deleted_at timestamptz null`: soft delete.
- **Audited tables** (marked A) have the audit trigger attached.
- Row-level security is on for every table. No table is readable by the `anon` role.
- Quantities are `numeric(14,3)`. Money is `numeric(14,2)` with a `currency_code char(3)` beside it.
- Dates of activity (`report_date`, `movement_date`) are plain `date`, meaning the day at the place, not a UTC instant.

## 2. Places and people

```
place_type ──< place >── place_closure
                 │ └──< place_link (kitchen supplies school)
                 └──< place_target (enrolment over time)
profile ──< assignment >── role ──< role_permission
                 └── place
```

**place_type** (key)
| column | type | note |
|---|---|---|
| key | text pk | `country`, `region`, `kitchen`, `school`, `class` |
| label | text | shown to users, translatable |
| parent_type_key | text null fk | which level it sits under |
| holds_stock | bool | kitchen: true |
| reports_daily | bool | kitchen: true. A daily report is expected from each such place |
| counted | bool | school, class: true. Count lines may point here |
| sort | int | |

**place** (S, A)
| column | type | note |
|---|---|---|
| id | uuid pk | |
| type_key | text fk place_type | |
| parent_id | uuid null fk place | |
| name | text | |
| code | text null | client's own reference |
| timezone, currency_code, locale | text null | set at country level, inherited downward |
| working_weekdays | int[] null | 1=Mon..7=Sun, inherited downward. Default `{1,2,3,4,5}` |
| attrs | jsonb default '{}' | room for client-specific fields |
| active | bool default true | |

**place_closure**: `ancestor_id`, `descendant_id`, `depth`. One row for every ancestor-descendant pair including self (depth 0). Maintained by trigger on `place` insert and on change of `parent_id`. Never written by the app.

**place_link** (S, A): `id`, `kind text` (only `supplies` for now), `from_place_id` (kitchen), `to_place_id` (school), `valid_from date`, `valid_to date null`. A school is supplied by one kitchen at a time; enforce no overlapping date ranges per `to_place_id`.

**place_target** (S, A): `id`, `place_id`, `target_key text` (`enrolment`), `value numeric`, `valid_from date`, `valid_to date null`. No overlapping ranges per place and key.

**calendar_exception** (S, A): `id`, `place_id`, `day date`, `kind text` (`closed`, `open`), `note`. Applies to the place and everything beneath. `open` marks an extra working day.

**profile** (S, A): `id uuid pk` = `auth.users.id`, `full_name`, `phone`, `locale`, `active`.

**role** (key): `key`, `label`. **role_permission**: `role_key`, `permission`.

**assignment** (S, A): `id`, `user_id`, `role_key`, `place_id`. Unique on the three.

### Permissions (fixed list, known to code)

| permission | allows |
|---|---|
| `daily.view` | read daily reports and count lines |
| `daily.enter` | create and edit the day within the correction window |
| `daily.correct` | edit any day |
| `stock.view` | read stock movements and balances |
| `stock.adjust` | opening stock, adjustments, wastage |
| `req.create` | create and submit requisitions |
| `req.approve` | approve or reject, send to vendor |
| `invoice.manage` | create and edit invoices |
| `watch.view` | dashboards, calendar, alerts |
| `admin.users` | users and assignments |
| `admin.places` | places, links, targets, calendar |
| `admin.items` | items, units, categories, prices, vendors, menus |

Feeding programme roles: head chef = `daily.view daily.enter stock.view req.create`; teacher = `daily.view`; programme manager = `daily.view daily.correct stock.view stock.adjust watch.view`; admin = all.

### The access function

```sql
can(p_permission text, p_place_id uuid) returns boolean
```
True when the signed-in user has an assignment whose role includes the permission and whose place is (a) an ancestor-or-self of `p_place_id`, or (b) the `from` side of a current `supplies` link whose `to` side is an ancestor-or-self of `p_place_id`. Case (b) is how a chef reaches the schools and classes the kitchen serves. `stable`, `security definer`, fixed `search_path`.

A teacher's `daily.view` at a school must show only that school's count lines, not the kitchen's stock: count lines are checked against the line's `place_id`, stock against the kitchen.

## 3. The daily report

**metric** (key): `key` (`meals_served`), `label`, `value_kind` (`int`, `decimal`), `counted_type_key` (level the count is entered at: `class`), `target_key null` (`enrolment`), `sort`, `active`.

**menu_option** (S, A): `id`, `place_id` (country or region it applies to), `name`, `active`.

**daily_report** (S, A)
| column | type | note |
|---|---|---|
| id | uuid pk | |
| place_id | uuid fk | the reporting place: kitchen |
| report_date | date | |
| status | text | `draft`, `submitted` |
| menu_option_ids | uuid[] | |
| note | text null | |
| submitted_at, submitted_by | | set on first submit |

Unique `(place_id, report_date)` where not deleted.

**count_line** (S, A): `id`, `report_id`, `metric_key`, `place_id` (class or school), `value numeric`. Unique `(report_id, metric_key, place_id)`. The line's place is a counted place beneath the report's place, or beneath a place the report's place supplies on the report's date (T38: the clinic example counts at wards beneath the clinic). `kitchen` for statistics is the report's place; `school` is the line's place or its parent.

### Edit rules (enforced in `sync_push` and by trigger)
- `daily.enter`: may write a report and its lines when `report_date >= today(place) - correction_window_days`.
- `daily.correct`: any date.
- Any change to a report already `submitted`, or to its lines or its stock movements, must carry a non-empty reason. The reason is written to the audit row.
- `report_date` cannot be in the future at the place.

## 4. Stock

**uom** (key): `code` (`kg`, `l`, `tin`, `bag`, `tray`), `label`.
**item_category** (S, A): `id`, `key` (`veggies`, `charcoal`, `dry_stock`), `label`, `sort`.
**item** (S, A): `id`, `category_id`, `name`, `uom_code`, `active`. The unit of an item with any movement cannot be changed.
**item_place_setting** (S, A): `item_id`, `place_id` (a stock-holding place, or an ancestor to set a default), `reorder_level numeric null`, `high_usage_factor numeric null`. Nearest ancestor wins.
**item_price** (S, A): `id`, `item_id`, `place_id` (country or region), `price numeric`, `currency_code`, `valid_from date`, `valid_to date null`.
**vendor** (S, A): `id`, `place_id` (country or region served), `name`, `email null`, `phone null`, `active`. **vendor_category** (S, A): `id`, `vendor_id`, `category_id`. Unique `(vendor_id, category_id)` where not deleted. It has an `id` and sync columns because the device keeps it (the vendor list on the day's screen is filtered by category); its place is its vendor's. `active = false` also means awaiting admin review: a user with `daily.enter` at a place beneath the vendor's place may insert a vendor only as `active = false` with no email or phone, and cannot change it afterwards (the chef's way to name a vendor not yet in the list); an admin approves it by setting `active`.

**stock_movement** (S, A)
| column | type | note |
|---|---|---|
| id | uuid pk | |
| place_id | uuid fk | kitchen |
| item_id | uuid fk | |
| movement_date | date | |
| kind | text | `opening`, `receipt`, `consumption`, `adjustment`, `wastage`, `transfer_in`, `transfer_out` |
| qty | numeric(14,3) | **signed**: receipts, opening, transfer_in positive; consumption, wastage, transfer_out negative; adjustment either. A check constraint enforces the sign per kind |
| report_id | uuid null fk | set for consumption and receipts entered on the day's screen |
| vendor_id | uuid null fk | receipts |
| invoice_id | uuid null fk | receipts, optional |
| unit_cost | numeric null | receipts, optional |
| note | text null | |

There is no balance column anywhere. Corrections edit the movement row; the audit log keeps the old value; every balance is recalculated because it was never stored.

### Derived (views and functions, security invoker so row-level security applies)

- `stock_balance(place_id, item_id, qty)`: sum of `qty` over non-deleted movements.
- `stock_daily(p_place, p_from, p_to)`: per item and day: opening (sum before the day), received, consumed, other, closing.
- `stock_usage(p_places, p_from, p_to, p_grain)`: consumption by item and kitchen per period.

Negative balances are allowed and shown in red. Blocking them would stop a chef from recording real usage when a receipt was forgotten.

## 5. Requests and invoices

**requisition** (S, A): `id`, `place_id` (kitchen), `category_id`, `period_start date`, `period_end date`, `status`, `vendor_id null`, `note`, `requested_by`, `submitted_at`, `decided_by`, `decided_at`, `decision_note`, `sent_at`.

Status moves only along: `draft → submitted → approved → sent → closed`, or `submitted → rejected`, or `rejected → draft` (revise). A trigger refuses any other move. `submitted` needs `req.create`; `approved`, `rejected`, `sent`, `closed` need `req.approve`.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> draft
    draft --> submitted : req.create
    submitted --> approved : req.approve
    submitted --> rejected : req.approve, with a note
    rejected --> draft : req.create, to revise
    approved --> sent : req.approve
    sent --> closed : req.approve
    closed --> [*]
```

**requisition_line** (S, A): `id`, `requisition_id`, `item_id`, `stock_on_hand numeric` (copied from the device's balance when the line is created, labelled with its date), `qty_requested`, `qty_approved null`.

**invoice** (S, A): `id`, `place_id` (kitchen), `vendor_id`, `requisition_id null`, `invoice_no`, `invoice_date`, `total_amount`, `currency_code`, `image_path null` (Storage), `flags text[]` (set by server: `price_high`, `total_mismatch`), `status` (`recorded`, `reviewed`).

**invoice_line** (S, A): `id`, `invoice_id`, `item_id`, `qty`, `unit_price`, `line_total`.

A server trigger sets `flags` on insert or update of an invoice or its lines:
- `price_high`: any line with `unit_price > standard price × (1 + price_tolerance)`, using the `item_price` valid on `invoice_date` for the nearest ancestor of the kitchen.
- `total_mismatch`: `abs(sum(line_total) - total_amount) > 0.01` when lines exist.

Storage bucket `invoices`, private. Path `<place_id>/<invoice_id>.<ext>`. Storage policies call `can('invoice.manage', place_id)` for write and `can('stock.view', place_id)` for read.

## 6. Watching

**alert** (A): `id`, `kind` (`missing_entry`, `low_stock`, `high_usage`, `invoice_flag`, `over_target`), `place_id`, `item_id null`, `day date null`, `ref_id uuid null`, `details jsonb`, `status` (`open`, `acknowledged`, `resolved`), `created_at`, `resolved_at`. Unique `(kind, place_id, item_id, day, ref_id)` so a re-run does not duplicate. Readable with `watch.view` at the place; `missing_entry` and `low_stock` also with `daily.enter`.

**notification**: `id`, `user_id`, `alert_id null`, `title`, `body`, `created_at`, `read_at null`. Readable only by its user. Pulled by sync.

How each is raised:
| kind | when | by |
|---|---|---|
| `missing_entry` | a working day at a daily-reporting place has no `submitted` report by the cut-off time (place's time zone). Each run looks at today and the days still inside `correction_window_days` (at least yesterday, at most 14 days), so a day that becomes a working day after the fact is caught while it can still be entered. Resolved automatically when the report arrives | `pg_cron` every 30 minutes |
| `low_stock` | balance below reorder level. Resolved when back above | on movement write, and nightly |
| `high_usage` | day's consumption per meal served (or raw, if no meals that day) above factor × mean of the previous 28 working days with data. Needs at least 7 such days, otherwise no alert | on report submit |
| `invoice_flag` | invoice `flags` not empty | invoice trigger |
| `over_target` | count above target for the place and day | on report submit |

A working day is: weekday in the place's `working_weekdays`, unless a `closed` exception covers it; or any day with an `open` exception.

### Report functions (all take place filter and date range, security invoker)
- `count_summary(p_metric, p_places, p_from, p_to, p_grain, p_group)`: grain `day|week|month|quarter|year`; group `none`, or a `place_type` key: a level that reports daily groups by the report's place (kitchen), a counted level by the line's place's ancestor-or-self of that level (school, class). Any other value is refused.
- `count_vs_target(p_metric, p_places, p_from, p_to)`: per top counted place (`top_id`, `place_id` null) and per counted place beneath it (`place_id`): served, target, percentage.
- `entry_calendar(p_place, p_from, p_to)`: per day: `entered`, `missing`, `not_working`, `future`.
- `stock_usage` and `stock_balance` from section 4.

## 7. Plumbing

**audit_log**: `id bigint identity`, `table_name`, `row_id uuid`, `place_id uuid null`, `action` (`insert`, `update`, `delete`), `old_row jsonb`, `new_row jsonb`, `reason text null`, `actor_id uuid`, `at timestamptz`, `mutation_id uuid null`. Written only by trigger. Insert-only: no update or delete grants to anyone. Readable where the user can read the row's place (the trigger stores `place_id` too for this check). The reason and mutation id reach the trigger through transaction-local settings set by `sync_push`.

**sync_mutation**: `id uuid pk` (from device), `user_id`, `received_at`, `result jsonb`.

**outbound_message**: `id`, `kind` (`requisition_email`), `to_address`, `subject`, `ref_id`, `status` (`queued`, `sent`, `failed`), `error`, `sent_at`.

**app_setting** (key): `key`, `value jsonb`. Holds `correction_window_days`, `entry_cutoff_time`, `price_tolerance`, `default_high_usage_factor`, `languages`, `min_app_version` (the lowest store-app version sync_push accepts without asking for an update; unset means no check).

## 8. What the device keeps

Dexie stores mirror the synced tables with the same names and columns, plus:
- `outbox`: see architecture section 5.
- `sync_state`: cursor per table, last successful push and pull times.
- `blob_queue`: invoice photos waiting to upload.
- `my_permissions`: flattened list of `(permission, place_id)` for hiding screens.

Balances on the device are calculated from the local `stock_movement` rows the same way the server does. The sum logic is written once in TypeScript and tested against the SQL with the same fixtures.

## 9. Where the next project's differences go

| Difference | Where |
|---|---|
| Different level names or depth | `place_type` rows |
| Different roles | `role`, `role_permission` rows |
| Counting something else (patients seen, kits handed out) | `metric` rows |
| Counted places inside the reporting place (wards of a clinic) rather than separate sites it serves | `place_type` nesting; no `place_link` needed |
| Extra fields on a place | `place.attrs` |
| A new kind of approval | new module, reusing `can()`, audit and sync |
| A different daily screen | replace `modules/daily` screens; tables stay |
