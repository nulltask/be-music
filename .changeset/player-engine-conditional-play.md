---
'@be-music/player-engine': minor
---

Play KaleidBeat `#CONDITIONAL` branches: `resolvePlayChart(source, { conditionalBranches: true })` returns the chart with every branch as `conditionalChart`, and a play given it (`PlayerOptions.conditionalChart`) evaluates each block at its chart position from the play's values (`conditionalLamp` supplies `LAMP`), plays the notes and sounds of the branch taken, and counts the chart with its `#DEFAULT` branches; so does plugout when it leaves the AUTO SCRATCH notes out of the count. The replay records each block and the branch it took (`chart.conditionalBlocks`, note `conditional` tags); re-judging, chart verification and replay playback (`conditionalSelections`) follow them, and `isReplayNotePlayed` and `isReplayDefaultNote` tell which notes a replay played, and `resolveReplayNotesEndUs` when the last of them ends.

Apply BPM and STOP changes across conditional blocks to later decisions, notes, sounds and beat position. Keep early hits and their long-note tails across branch switches so the same lane and beat cannot score twice.

Judge a long note or FREE ZONE held into a branch that changes the tempo at its new end, in live play, AUTO and re-judging; the replay records that end as the note's `playedEndTimeUs`. Once a block has picked its branch, measure empty POORs against the notes of that branch.

Refresh channel 99 text, the key-bound BGA (channel A5, `#SWBGA`) and the displayed play duration when a conditional choice changes the timeline, and stop the text, the key-bound BGA and the CHANGEOPTION cues where the negative BPM of the branches in play stops them, as in the same chart written without the block.

Evaluate nested BMS choices only on the selected path, and close a nested block when its parent takes another branch. Keep sibling notes and sounds out of play and preserve the default layout for replay verification.

Recalculate subsequent decisions, notes and sounds after a branch changes measure lengths. Apply the LR2 unset-slot duration to negative STOP declarations.

Apply LR2 negative-BPM reversals on the selected path, including when the choice removes a reversal. Record the effective reversal and activation time for replay.

Leave the chart time already played alone when a branch places a BPM, STOP or SCROLL object before its block: that of `#DEFAULT` holds in every branch, and the others are ignored. Such an object moved notes already judged, so re-judging gave another result or the replay failed chart verification.

Rebuild overlapping BPM and STOP changes on the selected path. In practice, keep the selected notes and move the start and end of the range and the loop preview with the music. The start stayed on the default clock, so a branch before the range that sped the tempo up skipped notes of the range.

Check replay reversals against the branch choices and timing in the play fingerprint.

Recalculate practice loops when a branch adds or removes a negative BPM. Keep BGM after the reversal silent when seeking.

Apply branch-specific CHANGEOPTION cues on the selected tempo map and save their effective times in replays.

Keep conditional timing, playback and replay in sync with scroll REMOVE, ADD and SOFTLANDING. Record whether REMOVE changed the selected path.

Sound the notes a block brings in at its own time when AUTO took the lanes of a manual play. AUTO had judged them before it sounded them, and took them for notes the player had hit.

End a play that a negative BPM reverses at the reversal when only a branch not taken has notes ahead, as LR2 ends one without them; it went on until it was left.

Wake the play loop at conditional decisions between frames to reduce late branch sounds without evaluating conditions early.

Set `chartCompatibility: 'kaleidbeat-1.0.4'` on `resolvePlayChart` to follow KaleidBeat's keyboard declarations, branch timing restrictions and treatment of nested blocks. Pass `chartPath` for layout detection. Default chart handling stays unchanged.

BGA transitions no longer flash the previous image when a frame clock rounds down immediately after a cue.

With the KaleidBeat 1.0.4 profile, channel 26 stays on the second side unless `#PLAYER 3` and the lane arrangement qualify it as a pedal.

Judge a press just before a block against the notes of the branch the block then picks, at the time of the press. Such a press charged an empty POOR and left the note to be missed, while re-judging the replay counted a hit. An LR2 BAD also goes on to the notes of that branch. A press waits for the block too when it decides the lane an ANY KEY press goes to, or whether a mine or potion is there to go off. Presses inside a FREE ZONE wait as well, and those still waiting when the player gives up or the gauge fails the play are judged against the notes in play.

Charge an empty POOR near a block at the press, against the notes on the lane then. Re-judging measured it against the notes of the branch taken, so its count could differ from the play's, and could give a press to a note that the tempo of the branch had only brought near later. The replay now records what such a press had ahead of it (`ReplayInputEvent.undecided`, `ReplayNote.movedAtUs`).

Take no block a failed play never reached when seeking past its end.

Set off the mines a branch brings sooner than the default tempo had them. Record a shared note hit early, before a branch that changes the tempo, at the time it was hit, so re-judging the replay hits it too.

End a play when the branches taken end, as the same chart without the block would, but not before a block that can still bring in notes or background sound. `resolveConditionalBranches` (`@be-music/player-engine/display`) gives the branch in play of each block, and `PreparedPlaybackChartData.onConditionalTimeline` passes them with the new timeline.

Record `chart.arrangedNotes`, the notes as the play laid them out, when a branch moved, replaced or left out any, so that a playback and a retry can match them with the chart (`resolveReplayArrangedNotes`).

Judge a FREE ZONE by the inner notes of the branch taken, and keep the tail of a long note let go before the block where it was judged. Keep a long note hit before a block a long note when the branch speeds the tempo up so much that its tail would come before its head; the replay of such a play could not be read.

Leave a reversal on another branch unchecked in chart verification when the play document cannot decide it, instead of refusing the replay. A play in which either player took a branch other than `#DEFAULT` is `unchecked` (`conditional`) too, because the document does not hold that branch's notes, and a `playedEndTimeUs` that no branch explains is a mismatch. Parsing rejects a note tagged with a block the replay does not have: the simulation left such a note out while the verification counted it, so a replay with missed notes could pass as a verified full combo.

Seek past a block on the clock of the branch it takes, so that the branch's notes before the target do not come back as misses.
