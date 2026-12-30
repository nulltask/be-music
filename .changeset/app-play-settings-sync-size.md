---
'@be-music/app-play': patch
---

Keep syncing the settings of a player with many favourites. Once the document passed 64 KiB, at about 580 favourites, no change to any setting reached the account or the player's other devices again, and nothing said so. A larger document is now sent without `keepalive`, which browsers limit to 64 KiB, and is given the time its size needs. When the server refuses a document for its size, the Options dialog says so.
