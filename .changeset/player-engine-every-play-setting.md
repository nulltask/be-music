---
'@be-music/player-engine': minor
---

Both players of a two-player play, and a replay that is judged again, now take their judging options from one complete list, so an option added later cannot reach one of them and be missed by another. `classifyReplayAssists` has a rule for every field a replay records about its play, and takes the narrower `AssistPlay` and `AssistChart` types, which name the facts it reads.
