# One card per park, January 2027

Some parks were in the catalogue twice (a hand-written card and an OpenStreetMap import), and Plopsaland De Panne had no visible card.

| File | What it is |
|---|---|
| `apply.sql` | copies the 12 rows it touches to `catalogue_cleanup_backup` (batch `2027-01-parks`), fixes the place of the kept cards, hides the 6 second copies and switches on Plopsaland and Plopsaqua in De Panne |
| `revert.sql` | the way back |

Hidden (the other card stays): the OpenStreetMap copies of Bobbejaanland, Pairi Daiza, Planckendael, Zoo Antwerpen, Mini-Europe and Exit Games Antwerpen ("Antwerp Clue").
A copy is only hidden when no match, plan or deal uses it. Each one has an `activity_audits` row (rule `duplicate_of_better`), so Admin -> Catalogus-kwaliteit can restore it.

The catalogue import does not bring them back: `seed/build-seed.ts` skips these six OpenStreetMap ids, and it only adds rows that are missing.
Before this change it used `INSERT OR REPLACE`, which deleted and re-added every row, and with it the swipes, matches and audit rows.

Applied to production on 2 January 2027 (approved by the owner). Time Travel bookmark from just before:
`00002682-00000000-00005154-1fcecbe0df43f24ed7bbc58aa0760947`.

Apply (writes to production, so ask first and note the Time Travel bookmark):

```bash
npx wrangler d1 execute vibin-db --remote --file=data/catalogue/2027-01/apply.sql
```
