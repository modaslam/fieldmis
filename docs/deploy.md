# Deploying a client

One Supabase project and one Cloudflare Pages site per client (architecture section 8). This document takes you from nothing to a signed-in admin on the client's own address. Allow about an hour.

Run every command from the repository root unless it says otherwise. `<ref>` is the Supabase project reference, the short code in the project's URL.

## 0. Before you start

You need:

- A Supabase account and a Cloudflare account, each with permission to create a project.
- Node 22 or later, and `npm ci` run once in the root and in `app/`.
- The Supabase CLI (`npx supabase`, installed with the repository) and `psql` and `pg_dump` version 17 or later (needed for backups and the restore drill).
- The client's configuration file, written and tested on a laptop as `docs/new-project.md` describes.
- For requisition email: a Resend account with the sending domain verified, and an API key.
- The domain name the client will use, and who controls its DNS.

Write down as you go: the project ref, the database password, the project URL, the anon key. The **service-role key** is shown in the same place as the anon key. It is for the steps below that say so, and for the backup job. It never goes into `app/`, a `VITE_` variable, or Cloudflare Pages.

## 1. Create the Supabase project

1. In the Supabase dashboard choose **New project**. Name it after the client. Pick the region nearest the client's users. Set a long database password and keep it in the team's password manager.
2. Under **Project Settings → Data API** copy the project URL and the `anon` key. Under **API Keys** note where the `service_role` key is.
3. Under **Authentication → Sign In / Providers** switch off **Allow new users to sign up**. Users are created only by an admin (section 5 for the first, then the Users tab).
4. Under **Authentication → URL Configuration** set **Site URL** to the address from section 6 or 7 (use the `*.pages.dev` address until the custom domain is live).
5. Check **Database → Backups**. Daily backups are part of the paid plans; on a plan without them the weekly exports in section 9 are the only copy, so use a paid plan for any client with real data.

## 2. Apply the migrations

```powershell
npx supabase login
npx supabase link --project-ref <ref>
npx supabase db push --remote --dry-run
npx supabase db push --remote
```

The dry run lists every file in `supabase/migrations/`. The push applies them in order. They create the tables, row-level security, the sync registry, the `invoices` Storage bucket (private) and its policies, and the two cron jobs (`raise-missing-entries` every 30 minutes, `check-low-stock` nightly). Nothing else is needed for the schedule: the migration enables `pg_cron` and registers the jobs.

Check the jobs exist. In **SQL Editor** run:

```sql
select jobname, schedule from cron.job order by jobname;
select id, public from storage.buckets;
```

Expect `check-low-stock`, `raise-missing-entries`, and one bucket `invoices` with `public = false`.

Never edit a migration that has been applied. A change is a new numbered file, applied with `db push` again.

## 3. Load the client's configuration

This writes the place levels, roles, metrics, units, categories and settings from the config file. It uses the service-role key, from your shell only:

```powershell
$env:SUPABASE_URL = "https://<ref>.supabase.co"
$env:SUPABASE_ANON_KEY = "<anon key>"
$env:SUPABASE_SERVICE_ROLE_KEY = "<service-role key>"
npx tsx supabase/seed/load-config.ts config/<client>.json
```

It is safe to run again; unchanged rows are not written. Do not run `npm run seed`: that creates demo users with known passwords and refuses a non-local address on purpose.

Close the shell (or remove the three variables) when you are done with this step.

## 4. Deploy the Edge Functions and set their secrets

```powershell
npx supabase functions deploy invite-user send-requisition
npx supabase secrets set RESEND_API_KEY=<key> EMAIL_FROM="Orders <orders@client.example>" PROGRAMME_NAME="<programme name>"
npx supabase secrets list
```

| Secret | Used by | Meaning |
|---|---|---|
| `RESEND_API_KEY` | send-requisition | Resend key. Required in production |
| `EMAIL_FROM` | send-requisition | Sender, on a domain verified in Resend |
| `PROGRAMME_NAME` | send-requisition | Optional. Else the name of the top place is used |
| `EMAIL_DRY_RUN` | send-requisition | Leave unset. `true` logs mail instead of sending (local runs only) |

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are supplied to functions by the platform. Both functions require a signed-in caller (JWT verification stays on; do not pass `--no-verify-jwt`). `invite-user` also checks `admin.users` at the place.

## 5. Create the first admin

`invite-user` needs an admin to call it, so the first one is made by hand.

1. **Authentication → Users → Add user → Create new user.** Enter the admin's email and a password, and tick **Auto Confirm User**.
2. In **SQL Editor** run this once, with the email, name and top place name changed. It creates the top place (the one place level that has no parent in the config), the profile and an `admin` assignment there:

```sql
with top as (
  insert into public.place (type_key, name)
  select key, 'Programme name' from public.place_type where parent_type_key is null
  returning id),
prof as (
  insert into public.profile (id, full_name)
  select id, 'First Admin' from auth.users where email = 'admin@client.example'
  returning id)
insert into public.assignment (user_id, role_key, place_id)
select prof.id, 'admin', top.id from prof, top;
```

3. Check it: `select count(*) from public.assignment;` returns 1.

If the programme has more than one place at the top level (for example two countries), create the others in Admin → Places, then add an `admin` assignment for this user at each one so the admin sees the whole programme.

From here on, create all other users in the app: Admin → Users. Ask the first admin to change the password after the first sign-in.

## 6. Build and deploy the app to Cloudflare Pages

The app reads two build-time variables. Both are public by design:

| Variable | Value |
|---|---|
| `VITE_SUPABASE_URL` | `https://<ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | the `anon` key |

Do not set `VITE_E2E`. Do not set anything holding the service-role key.

**Option A: upload from your machine.** Simplest, and nothing else to maintain.

```powershell
cd app
$env:VITE_SUPABASE_URL = "https://<ref>.supabase.co"
$env:VITE_SUPABASE_ANON_KEY = "<anon key>"
npm run build
npx vitest run src/core/noServiceKey.test.ts
npx wrangler login
npx wrangler pages deploy dist --project-name <client-project>
```

The first run offers to create the Pages project. The result is at `https://<client-project>.pages.dev`. The `vitest` line fails if the built files contain a service-role key.

**Option B: build on Cloudflare from Git.** In **Workers & Pages → Create → Pages → Connect to Git**, pick the repository and set: root directory `app`, build command `npm run build`, build output `dist`, and add the two variables above under **Settings → Variables and Secrets** for Production (and Preview if used). Pushes to the production branch then deploy.

The app is a single-page app: Pages serves `index.html` for any path it has no file for, so no redirect rules are needed (do not add a root `404.html`, which would switch that off).

## 7. Custom domain

1. **Workers & Pages → your project → Custom domains → Set up a custom domain.** Enter the name, for example `mis.client.example`.
2. If the domain's DNS is on Cloudflare the record is added for you. Otherwise add the `CNAME` the page shows, at the client's DNS provider.
3. Wait for the status to become **Active** (certificate issued).
4. In Supabase **Authentication → URL Configuration** set **Site URL** to `https://mis.client.example`.

## 8. Check the whole thing

Open the site in a private window on a phone and on a computer.

1. Sign in as the first admin. The Admin page opens and the top place shows in Places.
2. Users → create a test user with a role at one place. Sign in as them in another window: they see only that place.
3. Turn the network off in the browser tools, enter something as that user, turn it on: the sync mark clears and the row is in the table (`select count(*) from public.sync_mutation;`).
4. As an admin, upload an invoice photo on the invoices page; it appears in **Storage → invoices** under `<place id>/` and the bucket still shows **Private**.
5. Send a test requisition; the email arrives from `EMAIL_FROM`.
6. Delete the test user and test data when done (deactivate the user; do not leave test accounts with weak passwords).

## 9. Backups

Two copies, because Supabase's database backups do not include the files in Storage (only the records that point to them).

**Database.** Supabase takes daily backups on paid plans (**Database → Backups**), which you can restore from the dashboard. Besides that, keep your own copy when a client asks for one: section 10 shows the commands.

**Invoice files, weekly.** `supabase/ops/export-invoices.ts` copies every file in the `invoices` bucket into a folder, with `manifest.json` listing the files, their sizes and any that failed. It exits with an error if any file could not be copied. `.github/workflows/backup-invoices.yml` runs it every Sunday at 02:30 UTC, encrypts the result with a passphrase and keeps it as a workflow artifact for 90 days. It does nothing until the secrets below are set.

To switch it on, add three secrets under **Settings → Secrets and variables → Actions**:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`, which lives in GitHub's secret store and in no other file
- `BACKUP_PASSPHRASE`, a long random passphrase. Keep a copy in the team's password manager: without it nobody can open the backups.

Then run the workflow once from the **Actions** tab (**Run workflow**), download the artifact, unzip it and open the copy to check it. `gpg` asks for the passphrase:

```sh
gpg --decrypt invoices.tar.gz.gpg | tar -xz
```

Anyone who can read the repository can download the artifact, which is why it is encrypted. Use a private repository for a live client all the same.

If the repository is not on GitHub, run the same command from any always-on machine's scheduler. This copy is not encrypted, so keep it on an encrypted disk:

```powershell
npx tsx supabase/ops/export-invoices.ts D:\backups\invoices-$(Get-Date -Format yyyy-MM-dd)
```

Anything that must be kept longer than 90 days (tax rules often ask for years) should be copied by the client's own process from the artifact or the folder to storage they control. Keep the manifest with it. Check once a month that the latest run is green; a red run means that week has no copy.

## 10. Restore drill

Do this once when a client goes live, and again after any change to this procedure. It proves that a backup brings the data back and that people can still sign in. Use a scratch Supabase project (section 1, no config needed), never the live one.

Set two connection strings (**Project Settings → Database → Connection string**; use the session pooler address if your network has no IPv6):

```powershell
$old = "postgresql://postgres.<oldref>:<password>@<host>:5432/postgres"
$new = "postgresql://postgres.<newref>:<password>@<host>:5432/postgres"
```

1. **Record what is there.** On the old project, in SQL Editor or `psql $old`, note the counts of `public.place`, `public.profile`, `public.assignment`, `public.audit_log`, `public.daily_report`, `public.invoice` and `auth.users`.
2. **Back up.** Three files, from `psql`-compatible tools:

```powershell
pg_dump $old --data-only --no-owner --table=auth.users --table=auth.identities -f 1-auth.sql
pg_dump $old --data-only --no-owner --schema=public --exclude-table-data=public.sync_table -f 2-public.sql
npx tsx supabase/ops/export-invoices.ts invoices-drill
```

   The sync registry (`sync_table`) is filled by the migrations, so it is left out. Anything outside `public`, `auth.users` and `auth.identities` is rebuilt by the platform or by the migrations (the cron jobs, the bucket).
3. **Make the new project the same shape.** Link to the scratch project and push the migrations (section 2). Loading the config (section 3) is not needed: the dump already holds the configuration tables.

```powershell
npx supabase link --project-ref <newref>
npx supabase db push --remote
```

4. **Restore the data.** `session_replication_role = replica` stops the triggers (audit, sync columns) from running again on rows that already carry their history. People are restored first, because profiles refer to them:

```powershell
$env:PGOPTIONS = "-c session_replication_role=replica"
psql $new -v ON_ERROR_STOP=1 --single-transaction -f 1-auth.sql
psql $new -v ON_ERROR_STOP=1 --single-transaction -f 2-public.sql
Remove-Item Env:PGOPTIONS
```

5. **Restore the files.** Upload each file in `invoices-drill` to the `invoices` bucket of the scratch project at the same path (`<place id>/<invoice id>.<ext>`), with the service-role key of the *scratch* project, using the Storage API or the dashboard. Paths must match exactly: the database records refer to them.
6. **Check.** The counts from step 1 match on the new project, `audit_log` included (a larger number means the triggers ran). Sign in to the scratch project as the first admin with the same password. The invoice photo opens. Run `npx tsx supabase/ops/export-invoices.ts check` against the scratch project and compare the files with `invoices-drill`.
7. **Delete the scratch project** (Project Settings → General → Delete project).

### Drill record

| Date | Where | Result |
|---|---|---|
| 2026-12-19 | Local Supabase stack as the scratch project (Docker, Postgres 17, the same migrations) | See below |

On 2026-12-19 the drill was carried out against the local stack: the demo seed (5 users, 36 places, 137 audit entries) and two invoice files were backed up with the commands above (`pg_dump` run inside the database container), the database was wiped with `supabase db reset`, which leaves exactly what a new project has after `db push`, and then restored. Counts before and after were identical for `place`, `place_closure`, `profile`, `assignment`, `audit_log` (137, so no triggers re-ran) and `auth.users`; all five demo users signed in with their old passwords (`npm run seed:check`); the cron jobs and the private `invoices` bucket came back from the migrations alone; the two files exported from the restored bucket were byte-identical to the originals.

Two problems were found and are fixed in the commands above: a default `supabase db dump --data-only` also dumps `auth` sessions and logs, Storage and function-hook tables, which collide with a fresh project's own rows, and `public.sync_table` is filled by the migrations and so collided as well.

The drill against a scratch project in the cloud (steps 1 to 7 as written) is part of the first real deployment. Add a row to the table when it is done.

## 11. Security checklist

Run before a client goes live and after any migration.

| Check | How |
|---|---|
| Every table has row-level security | `npm run db:test` runs `supabase/tests/028_security_coverage.test.sql`, which fails with the table names if any table in `public` or `private` lacks it, any view skips the caller's rights, or any Storage bucket is public. Against the live project, run `select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r','p') and not c.relrowsecurity;` and expect no rows |
| No service-role key in the app | `npm run build` as in section 6, then `npx vitest run src/core/noServiceKey.test.ts` (in `app/`). It reads the source, any `.env*` file and `app/dist`, and fails on the name or on a key whose role is `service_role`. It also runs in `npm test`. In Cloudflare, open **Settings → Variables and Secrets** and confirm only the two variables from section 6 are there |
| Storage is private | `select id, public from storage.buckets;` shows `public = false`. A signed-out request to `https://<ref>.supabase.co/storage/v1/object/public/invoices/x` must answer an error, not a file |
| Nobody can sign themselves up | Authentication → Sign In / Providers: sign-ups off |
| Functions need a sign-in | `curl -i -X POST https://<ref>.supabase.co/functions/v1/invite-user` answers 401 |
| Keys | The service-role key is held only by: you for sections 3 and 9, GitHub's secret store for the backup job, and the platform for functions. Rotate it (Project Settings → API) if it was ever pasted anywhere else |

## 12. Updating a live client

1. Merge and test as usual (`npm run db:test`, `npm test`, `npm run e2e`).
2. New migrations: `npx supabase db push --remote --dry-run`, read the list, then `db push --remote`. Database functions stay backward compatible with the previous app version for at least one release, because phones keep the old app until they next load.
3. Functions: `npx supabase functions deploy <name>`.
4. App: repeat the build and `wrangler pages deploy` of section 6 (or push, for option B).
5. Open the site, sign in, and run the smoke test in section 8 steps 1 and 3.
