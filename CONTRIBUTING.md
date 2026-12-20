# fieldmis: rules for whoever implements

A reusable kit for field-operations MIS projects (daily entry on phones, stock, approvals, dashboards). Design is in `docs/`. Work is in `docs/04-tasks.md`.

## Before any task
1. Read the task in `docs/04-tasks.md` and the doc sections it names under **Read**.
2. Check that the tasks it builds on are ticked. If not, stop and say so.
3. Look up the current documentation for any library or CLI the task uses before writing code with it. Do not rely on memory for APIs or flags.

## While working
- Do one task. Do not start the next, and do not "improve" things outside it.
- Table and column names come from `docs/03-data-model.md`. If the task cannot be done with the model as written, stop and report the problem. Do not invent tables or columns.
- Database changes go in a new numbered file in `supabase/migrations/`. Never edit a migration that is already committed.
- Every new table: row-level security on, policies that call `can()`, sync columns and audit trigger where the data model marks S and A (an audited table also gets a line in `audit_read_permission()`, or nobody can read its history), an entry in the sync registry, and pgTAP tests for who can and cannot read and write it.
- The app writes synced tables only through `sync_push`. No direct inserts or updates from the app.
- Field screens (`modules/daily`, own-kitchen parts of `stock` and `procurement`) read and write the local store only.
- A module imports from `core`, `sync` and `ui`, never from another module.
- No user-visible text in code. Everything goes through i18next. Words for place levels and roles ("kitchen", "school", "head chef") come from the database. They must not appear in `app/src` outside test fixtures.
- No stored balances or totals. Sums are calculated.
- Screens follow `docs/05-design.md`. Use the colour tokens and the shared parts in `app/src/ui/`; no built-in Tailwind colours, hex colours, shadows, gradients or emoji in screens, and no screen styles its own buttons or inputs.
- Never use the Supabase service-role key in `app/`.
- Tests are part of the task. Write the failing test first where the task lists a "Done when" check.

## When done
- Run the checks under the task's **Done when**. Paste their output in your report. If one fails, say so plainly.
- Tick the task in the Progress list in `docs/04-tasks.md`.
- Commit with a message starting with the task id, for example `T13 daily report tables and rules`. No co-author line.
- Report anything you had to decide that the docs did not cover.
