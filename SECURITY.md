# Security policy

## Report a vulnerability

Contact the repository owner privately on GitHub, or use **Security → Report a vulnerability** when the repository shows it. Do not put details in a public issue. Say which commit you looked at, how to reproduce the problem and what someone could do with it. Never include real programme data, passwords or keys.

Fixes go to `main`. Whoever runs a copy of the kit is responsible for updating it.

## What protects the data

- The database decides who can read and write each row, by role and place. Hiding something in the app is never the protection. See section 6 of the [architecture](docs/02-architecture.md).
- The app only holds the public anon key. The service-role key bypasses every rule, so it belongs in the server's or GitHub's secret store and nowhere else.
- Invoice photos are in a private bucket. The weekly copy is encrypted before it leaves the job.
- Phones keep a copy of the data their user can see, so that they work offline. Deactivate the user when a phone is lost.
