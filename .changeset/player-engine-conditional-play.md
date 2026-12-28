---
'@be-music/player-engine': minor
---

Play KaleidBeat's `#CONDITIONAL` branches. Each block is evaluated at its chart position, in the order of the positions, from the values of the play, and the play then sounds and is judged as the same chart written without the blocks, with only the lines of the branches taken. A block without a `#DEFAULT` takes no branch when none of its conditions holds. A nested block is evaluated only on the branch taken, and closes when its parent takes another one. The note count, TOTAL and the maximum score are those of the chart with its `#DEFAULT` branches; plugout's AUTO SCRATCH leaves only the scratch notes of those branches out of the count.

How a host plays such a chart:

- `resolvePlayChart(source, { conditionalBranches: true })` returns the chart with every branch as `conditionalChart`, which `PlayerOptions.conditionalChart` and `preparePlaybackChart` take. Without it a play has the `#DEFAULT` branches only.
- `PlayerOptions.conditionalLamp` supplies `LAMP`. `RATE` is the score rate the result shows.
- A frame note carries `conditionalHidden` for a note of a branch the play is not taking. `resolveConditionalBranches` (`@be-music/player-engine/display`) gives the branch in play of each block, and `PreparedPlaybackChartData.onConditionalTimeline` passes the branches with the new timeline, those of the 2P player as a third argument.
- `chartCompatibility: 'kaleidbeat-1.0.4'` on `resolvePlayChart` follows KaleidBeat's keyboard declarations, branch timing restrictions and treatment of nested blocks; `chartPath` tells it the layout. Channel 26 then stays on the second side unless `#PLAYER 3` and the lane arrangement make it a pedal. Default chart handling does not change.

What a branch changes:

- Notes, mines, invisible objects and background sounds, and the notes outside the block that share a place with them. A long note begun outside a block ends where the branch taken has its end, or at the block when that branch has none.
- BPM, STOP, SCROLL and SPEED objects and measure lengths, with the time of all that follows, up to the next change in play. A negative STOP lasts as long as LR2's unset slot. Of several changes at one place, the later line of the file counts. A BPM, STOP or SCROLL object that a branch places before its block cannot depend on the choice: that of `#DEFAULT` holds in every branch.
- LR2's negative-BPM reversal, which a branch can bring in or take away, and scroll REMOVE, ADD and SOFTLANDING.
- The volume (`97` / `98`), `#EXRANKxx` (`A0`), the text (`99`), the key-bound BGA (`A5`, `#SWBGA`), the CHANGEOPTION cues, and the duration and the end of the play.

A seek, a start partway, a PRACTICE range and its loop, and AUTO taking over a manual play follow the branches in play in the same way, their sounds included. PRACTICE keeps the selected notes and moves the range with the music.

How presses and results count:

- A press shortly before a block sounds at once and waits for the branch, then is judged at its own time against the notes of that branch, after the judgments made meanwhile on other lanes. So does a press that the block decides the ANY KEY lane, a mine or a potion for, and one inside a FREE ZONE. An empty POOR does not wait: it is charged at the press, against the notes on the lane then.
- A play is a full combo when every note it judged is GOOD or better. The BP and the clear of an LR2 course count the notes left unjudged in the branches taken. LR2's money score stops at 200000. The summary and the replay results carry `fullCombo` and `playedNoteCount` for such a chart, and `isFullCombo` and `resolveCourseClearLamp` follow the verdict when it is present.
- In a two-player play each player takes the branches by their own values. What the players share follows the 1P player's branches: the background sounds, the clock, the volume and the `#EXRANKxx` changes.
- LR2's S-RANDOM, SCATTER and CONVERGE let notes that no play shows together share a lane when the notes of every branch do not fit side by side.

Replays:

- A replay records each block with the branch it took (`chart.conditionalBlocks`, `secondPlayer` for the 2P player's), the notes with the block they belong to (`conditional`, `conditional.clock` for one that the 1P player's tempo moved), the `LAMP` the play started with (`chart.conditionalLamp`), the end a note was played to (`playedEndTimeUs`), what a press near a block had ahead of it (`ReplayInputEvent.undecided`, `ReplayNote.movedAtUs`), and the notes as the play laid them out when a branch moved, replaced or left out any (`chart.arrangedNotes`). It also records the effective reversal, `#EXRANKxx` changes and CHANGEOPTION cues. Re-judging follows them and gives the result of the play.
- `PlayerOptions.conditionalSelections` and `conditionalSelections2P` play a replay back on its branches.
- `isReplayNotePlayed` and `isReplayDefaultNote` tell which notes a replay played, `resolveReplayNotesEndUs` when the last of them ends, `resolveReplayConditionalBranch` the branch a block took for the player of a lane, and `resolveReplayArrangedNotes` where the play had its notes.
- Parsing rejects a note tagged with a block that the replay does not have.

A BGA change no longer flashes the previous image when the frame clock rounds to just below the cue (`pickActiveBGACue`).
