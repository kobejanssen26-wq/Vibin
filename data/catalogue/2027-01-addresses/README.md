# Real address and position for the hand-written cards, January 2027

Many hand-written cards had no position in `seed/activities.ts`, so they sat on the town centre (eight of them on one point in Brussels). 24 cards get
their real street address; most also move, some by several kilometres.

| File | What it is |
|---|---|
| `apply.sql` | copies address, lat, lng and `updated_at` of the 24 cards to `catalogue_cleanup_backup` (batch `2027-01-addresses`), then fills them in. A card that got an address in the meantime is left alone |
| `revert.sql` | the way back |

The same values are in `seed/activities.ts` for the 22 cards that are in that file (Wijndomein Aldeneyck and Mangata Adventure are only in the database).

How it was checked: the address comes from the venue's own website; the position from the map on that site or from OpenStreetMap at that address.

Worth knowing:

- **Cooking workshop (Mmmmh!)**: its site says it left its own kitchen; public courses now run in the Les Secrets du Chef shop in Woluwe Shopping Center.
- **Coffee cupping (OR Coffee)**: no cupping is listed on the website any more. It got the address of their coffee bar in Ghent. Check that the activity still exists.
- **3 Fonteinen**: tastings are at the lambik-O-droom in Lot (part of Beersel).
- **Mangata Adventure**: its site refuses automatic visits. The address is the one a web search shows for its contact page, and OpenStreetMap agrees.
- **Guided painting night (ArtNight), not changed**: artnight.com only lists cities in Germany and Austria, plus online. Nothing in Brussels. The owner then had the card hidden: `../2027-01-artnight/`.
- **Left as they are**, sharing a point rightly (two places at one address): the chocolate and waffle workshops (Brussels), Escape Universe and KickCity
  (Genk), Goolfy and Laser Game (Namur), Oud Conynsbergh and Den Steenen Molen (Boechout).
- Bobbejaanland, Pairi Daiza, Planckendael and Mini-Europe are in `../2027-01/`.

Duplicates: with the right positions no new card has to be hidden. What is now close together is a separate thing (De Nekkerpool, run by the city since
1 January 2027; Bellewaerde Aquapark; Klimpark De Mosten). The seed builder now recognises nine more OpenStreetMap rows as copies: three are already
hidden in the database and six were never imported.

Applied to production on 2 January 2027 (approved by the owner). Time Travel bookmark from just before:
`0000268a-00000000-00005154-7a2e62841c07ea8106e0f45d469de846`.

Apply (writes to production, so ask first and note the Time Travel bookmark):

```bash
npx wrangler d1 execute vibin-db --remote --file=data/catalogue/2027-01-addresses/apply.sql
```
