# fieldmis

A reusable starting point for MIS projects of one common shape: people in the field enter a few numbers a day on a phone with poor internet, there is stock to track, purchases need approval, and managers want dashboards and Excel exports.

Generalised from one real brief, a school feeding programme (`docs/00-source-requirements.md`).

**State:** design only, drafted 2026-12-18. Nothing is built yet. The design is not yet approved; `docs/01-spec.md` §7 lists the questions; one is still open (how wide "generic" is). Decided: store apps yes, one deployment per client.

## Read in this order

| File | What |
|---|---|
| [docs/00-source-requirements.md](docs/00-source-requirements.md) | The original 47 requirements, with ids |
| [docs/01-spec.md](docs/01-spec.md) | What the kit is, what it does, what it does not |
| [docs/02-architecture.md](docs/02-architecture.md) | Approaches weighed, stack, offline sync, access |
| [docs/03-data-model.md](docs/03-data-model.md) | Tables, rules, derived sums |
| [docs/04-tasks.md](docs/04-tasks.md) | 55 tasks in 9 phases, each sized to be done on its own |
| [docs/05-design.md](docs/05-design.md) | The look, with mockups in [docs/design/mockups.html](docs/design/mockups.html) |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Standing rules for whoever implements |
