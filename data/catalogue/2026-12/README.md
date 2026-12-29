# Catalogue clean-up, December 2026

What the owner asked for and how it was done: see `docs/catalogue.md`.

| File | What it is |
|---|---|
| `plan.json` | what the rules decided for each of the 1,014 activities that were active (stays or goes, and why) |
| `overrides.json` | the hand decisions on top (hide, re-categorise, rescue with a found website, written descriptions) |
| `additions.json` | the new activities (Belgium and up to 90 km beyond the border), each with a website that answered, a photo from that website and a description written from what the site says |
| `sql/01_backup.sql` … `05_categories.sql` | the SQL, to be applied in this order with `npx wrangler d1 execute vibin-db --remote --file=…`, after migration 0027 |
| `../../../scripts/catalogue/revert.sql` | the way back |

Rebuild after a change: `python3 -I scripts/catalogue/build-sql.py <local.db> plan.json overrides.json additions.json sql/`, then
`python3 -I scripts/catalogue/verify-sql.py <local.db> sql/` (applies it to a copy of the data and checks everything, including the way back).
