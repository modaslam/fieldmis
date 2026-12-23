# fieldmis

A reusable kit for field-operations MIS projects. People in the field enter a few numbers a day on a phone with poor internet, there is stock to track, purchases need approval, and managers want dashboards and Excel exports.

A programme is described in configuration: its levels (country, kitchen, school), roles, counts, items, units and languages. Two worked examples are included, a school feeding programme and a clinic network, and both run on the same code.

<p>
  <img src="docs/images/dashboard.png" alt="Dashboard with meals served today, a trend for the month and figures per school" width="68%">
  <img src="docs/images/daily-phone.png" alt="Daily entry on a phone, with meals served per class" width="21%">
</p>

## What it does

- **Daily entry** that works with no connection and sends itself when the phone is back online
- **Stock ledger** per place, with every balance calculated from the movements behind it
- **Requisitions, approvals and invoices**, with vendor email and price checks
- **Dashboard, calendar and alerts** for missing days, low stock and unusual use, with CSV and XLSX export
- **Access by role and place**, enforced in the database
- **Audit history** of every submission and correction

It runs in the browser as an installable app, and on Android as a store app. The iPhone app and the store releases are the remaining task (T40 in [docs/04-tasks.md](docs/04-tasks.md)).

Built with React, TypeScript, Vite and Tailwind on Supabase (Postgres, Auth, Storage, Edge Functions). The Android app is the same build wrapped with Capacitor.

## Run it locally

You need Node 22 or later and Docker running.

```powershell
npm ci
npm --prefix app ci
npx supabase start
npm run e2e:prepare
```

`e2e:prepare` empties the local database and loads the demo programme. The demo logins are written to `.env.local`.

Copy [.env.example](.env.example) to `app/.env.local` and fill in the anon key that `npx supabase status -o env` prints. Then start the app:

```powershell
npm run dev
```

## Tests

| Command | What it runs |
|---|---|
| `npm test` | the app's unit tests |
| `npm run db:test:fresh` | the database rules, on an empty local database |
| `npm run fn:test` | the Edge Functions |
| `npm run e2e:full` | the app in a browser, on fresh demo data |

## Documentation

| File | What |
|---|---|
| [docs/new-project.md](docs/new-project.md) | Set the kit up for a new programme, up to the first demo |
| [docs/deploy.md](docs/deploy.md) | Go live, back up, restore and update |
| [docs/01-spec.md](docs/01-spec.md) | What the kit does and what it leaves out |
| [docs/02-architecture.md](docs/02-architecture.md) | Stack, offline sync, access |
| [docs/03-data-model.md](docs/03-data-model.md) | Tables, rules, derived sums |
| [docs/05-design.md](docs/05-design.md) | The look, with [mockups](docs/design/mockups.html) and [screenshots](docs/design/screens/final/index.md) |
| [docs/00-source-requirements.md](docs/00-source-requirements.md) | The 47 requirements behind the feeding programme example, with ids |
| [docs/04-tasks.md](docs/04-tasks.md) | The work, task by task |
| [docs/open-issues.md](docs/open-issues.md) | Known issues and their status |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Rules for contributors |

## License

[MIT](LICENSE). To report a security problem, see [SECURITY.md](SECURITY.md).
