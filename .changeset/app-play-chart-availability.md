---
'@be-music/app-play': minor
---

The select screen says which charts are played online, which cannot be played and why. A Registry chart that fails to load is marked with the reason (its release was taken down, deleted or made private, the server could not be reached, or this player does not support it) instead of looking playable. Starting a chart whose server could not be reached tries it again.

Mark charts that need the network as unavailable while offline and check their status again on reconnect.
