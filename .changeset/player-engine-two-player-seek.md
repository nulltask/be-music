---
'@be-music/player-engine': patch
---

A seek in a two-player play mixed both players' judgments into the one snapshot of the `seek` UI command. The snapshot is now the 1P player's and carries the 2P player's as `secondPlayer`, each with that player's own summary, combo, max combo and judgments. A one-player play's snapshot, double play included, is unchanged.
