# Spec: a reusable field-operations MIS kit

Status: draft, 2026-12-18. Not yet approved. Calls marked **(my call)** are open to change.

## 1. What this is and why

A client asked for an MIS for a school feeding programme (see `00-source-requirements.md`). That project was missed. The same shape of request comes up again and again from NGOs and small operators: people in the field enter a few numbers a day on a phone with poor internet, there is stock to keep track of, someone has to approve purchases, and a manager wants a dashboard and an Excel export.

The kit is a working codebase that covers that shape, so that the next such project starts from a running system that is configured and extended, in days, instead of from an empty folder.

Success means: for a new client of this shape, a demo with the client's own places, roles, items and words is running within two working days, and most of the remaining work is the parts that are truly particular to that client.

## 2. What "generic" means here (my call)

Generic in what is configured, fixed in how it works. The kit knows about six things and nothing else:

1. **Places in a tree.** Country, region, kitchen, school, class. Another client calls them district, warehouse, clinic, ward. The level names and the tree are data.
2. **People with a role at a place.** A role is a named set of permissions. A person holds a role at one place and it reaches everything beneath that place.
3. **A daily report from a place.** One report per place per day, holding counts (meals served per class) and stock lines. Which counts exist is data.
4. **A stock ledger per place.** Every change in stock is a row. Balances are always calculated, never typed in.
5. **A request that someone approves.** Requisition, approval, send to vendor, invoice.
6. **Watching.** Missing days, low stock, odd usage, high prices; dashboards, trends, exports.

A new project changes the configuration (names, levels, roles, counts, items, units, thresholds, languages) and adds code only for what none of the six covers.

It is **not** a form builder. A client who needs arbitrary surveys is better served by KoboToolbox, ODK or DHIS2, which exist, are free and are good at that. The kit is for the cases those tools handle badly: a stock ledger, approvals, and a screen a cook can use without training.

## 3. People

Named as in the feeding programme. Each is a configured role, not code.

| Role | Sits at | Does |
|------|---------|------|
| Head chef | a kitchen | Enters the day: meals served per school and class, stock used, stock received. Sees the kitchen's own data. Raises requisitions. |
| Teacher | a school | Sees meals served at the school and its trends. Changes nothing. |
| Programme manager | a region or country | Sees everything beneath. Corrects entries. |
| Admin | the top | Everything, plus users, places, items, prices, approvals. |

## 4. What it must do

Grouped by the six things. Each line names the source requirements it covers.

### 4.1 Places and people
- Admin creates places of any configured level and moves them in the tree. (UA-5)
- A place that holds stock (kitchen) can be linked to the places it serves (schools). Stock belongs to the kitchen, counts belong to the school or class. (SM-4, DE-2)
- A place can carry a target figure with a start date, such as enrolment, so that a change of term does not rewrite history. (FM-2)
- Admin invites users and gives each one or more role-at-place assignments. (UA-1, UA-5)
- Nobody can read or write a row outside their reach. This is enforced in the database, not only in the screens. (UA-2, UA-3, UA-4, TR-5)
- A country-level place sets language, currency and time zone for everything beneath it. (TR-7)

### 4.2 The daily report
- The chef picks a date (today by default) and sees the schools and classes the kitchen serves, each with a box for the count. (DE-1, DE-2, DE-3, FM-1)
- The same screen has stock used and stock received. Each item shows its unit beside the box; the unit is fixed by the item. A receipt names a vendor. (DE-4, DE-5, DE-6)
- The chef picks what was on the menu from a list the admin maintains per country. (TR-8)
- Everything works with no connection. A clear mark shows what has and has not reached the server. (DE-9, TR-3, TR-4)
- Submitting locks the day as "submitted". It can still be corrected: by the chef within a set number of days (default 3, **my call**), by a manager at any time. A correction after submission needs a short reason. (DE-7, UA-3)
- Every submission and correction is recorded with who, when, old value, new value and reason, and can be viewed from the entry. (DE-8, UA-6)

### 4.3 Stock
- Opening stock, receipts, consumption, adjustments and wastage are ledger rows. Closing stock for any day is the sum up to that day. (SM-1, SM-2)
- Stock and usage can be viewed per kitchen and per item. (SM-3, AD-4, AD-5)
- Items belong to a category, have one unit, and can have a standard price that changes over time. (DE-6, TR-9)

### 4.4 Requests and approvals
- A requisition is for one kitchen, one category and one period. It lists that category's items with current stock filled in, and a box for the quantity wanted. (PR-1, PR-2, PR-3)
- Chef submits, admin approves (and may change quantities) or rejects with a reason. (PR-4)
- An approved requisition can be emailed to a vendor from the app. The send is logged. (PR-5)
- An invoice records vendor, number, date, total, line items and a photo. (TR-10)
- An invoice is flagged when a line's unit price is above the standard price by more than a set percentage (default 10%, **my call**), or when the lines do not add up to the total. (TR-11)

### 4.5 Watching
- A working day with no submitted report by a cut-off time is a missing entry. The chef is told in the app; the manager sees it. (FM-4)
- A calendar per kitchen shows each day as entered, missing (red), or not a working day. (FM-5)
- Low stock: balance below the item's reorder level for that kitchen. (SM-5)
- Unusually high consumption: a day's usage of an item more than a set multiple (default 1.5, **my call**) of that kitchen's own average over the previous 28 working days. Where meals were recorded the comparison is per meal served, so a big day does not raise a false flag. (SM-5)
- Counts against target: served compared with enrolment, per school and class. (FM-2)
- Dashboard: total served today, by school and by kitchen, trends by day, week, month, quarter, year or any range, stock used by item and kitchen, current balances. Simple charts, filters by place and date. (AD-1 to AD-6, FM-3)
- Any table on screen can be copied, or downloaded as CSV or XLSX. (AD-6, TR-6)

### 4.6 Across everything
- Runs on Android, iPhone and Windows. Android and iPhone users can get it from the Play Store and App Store; Windows users, and anyone who prefers, install it from the browser. (TR-1)
- A new chef can complete a day's entry without being shown how. Large touch targets, one screen for the day, the fewest possible words, every word translatable. (TR-2)
- Data lives in one central database with automatic backups. (TR-5)

## 5. Not doing

- A drag-and-drop form or report builder.
- Accounting, payments, payroll.
- Barcode scanning, batch and expiry tracking, multi-unit conversion (an item has exactly one unit).
- Transfers of stock between kitchens in the first version. The ledger allows for them; no screen is built.
- SMS, WhatsApp or push notifications in the first version. In-app and email only.
- Separately written native apps. The store apps are the same web app in a wrapper (decided 2026-12-18, see §7).
- Many clients sharing one database. Each client gets their own deployment.

## 6. Would make it a failure even if it works

- A chef loses a day's entry because the phone was offline or the browser was closed.
- A stock balance that cannot be explained by the rows behind it.
- A teacher or chef can see another school's or kitchen's data by any route.
- Starting the next project means renaming "kitchen" in code.
- It needs a training session.

## 7. Open questions

Until answered, the drafts assume the first option of each open question.

1. **How wide is "generic"?** Open. Assumed: the six-thing shape above (field entry + stock + approvals + watching). The alternative is narrower (feeding programmes only, which lets the screens be more specific) or wider (any data collection, which is the form builder ruled out above).
2. **Do clients need apps in the Play Store and App Store?** Answered 2026-12-18: yes, it can be. The web app is wrapped for both stores (tasks T39 and T40). The browser-installed version stays, for Windows and as a fallback.
3. **One deployment per client.** Answered 2026-12-18: yes, per client. No client column on any table. Original wording of the question: One deployment per client, or one hosted product many clients sign up to?** Assumed: one per client. The second adds a client column to every table and changes every access rule, so it must be decided before the first migration.
