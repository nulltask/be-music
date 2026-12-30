---
'@be-music/player-scene-model': minor
---

`playResultFromPlayState` takes the replay a play played back as `playedReplay`, in place of the `fromReplay` flag, and limits the lamp by the options that replay recorded. The flag alone left out the assist limit, so an assisted play's replay showed a better lamp than the play. The result still carries `fromReplay`, and no `replay` of its own.
