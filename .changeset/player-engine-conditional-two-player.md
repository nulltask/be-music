---
'@be-music/player-engine': minor
---

Re-judging a two-player play now agrees with the live play when the players take different branches of a KaleidBeat `#CONDITIONAL` block. Both players wrote the branch they took to one shared list, so the later one won: re-judging gave the other player the wrong notes, BP and full combo, and the background sounds could follow either player.

Each player now takes the branches by their own values, `RATE` by the notes of their own side, and the background sounds follow the 1P player's branches. So does the clock the players share: a branch of the 1P player that changes the tempo moves the 2P notes too, and one that only the 2P player took changes no tempo. The replay records the 2P player's branches in the optional `chart.conditionalBlocks[].secondPlayer`, and marks the notes the 1P player's tempo moved, on either side, with `conditional.clock`; the new `resolveReplayConditionalBranch` returns the branch a block took for the player of a lane, and `isReplayNotePlayed` now reads the note's `channel`. `PlayerOptions.conditionalSelections2P` gives the 2P player's branches when a replay is played back. A replay without them still parses and plays both players on the branches it has. Other plays keep their results.
