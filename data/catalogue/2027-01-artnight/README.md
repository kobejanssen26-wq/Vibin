# ArtNight card hidden, January 2027

The hand-written card "Guided painting night" (`act_artnight-brussels`) offered an ArtNight evening in Brussels, but artnight.com lists no Belgian city.
The owner asked to hide it.

| File | What it is |
|---|---|
| `apply.sql` | writes what the app writes when the owner removes a card in Admin -> Swipe Manager (decision, audit row, log line) and hides the card; a copy of the old values goes to `catalogue_cleanup_backup` (batch `2027-01-artnight`) |
| `revert.sql` | the way back. Admin -> Swipe Manager -> undo does the same |

Nothing is deleted. Running groups that had the card in their stack no longer show it.

Applied to production on 2 January 2027 (approved by the owner). Time Travel bookmark from just before:
`0000268d-00000000-00005154-af39e1220ac2ef84aa0eb651e6afc9a4`.
