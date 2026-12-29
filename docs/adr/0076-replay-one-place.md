[Japanese version](./0076-replay-one-place.ja.md)

# 0076: Keep each fact of a play in one place in a replay

## Context

A replay is judged again whenever a result is needed: by the player, by the terminal player and by the Scoreboard. What it says of a play must therefore have one meaning. A review of the format found facts that had two places, or none that a reader could check:

- A NONSTOP run was stored twice: as the one play of its stitched chart, and as a replay cut out for each stage. The two could disagree, and the file was about twice as large as it had to be.
- An option was recorded in a field of `play` and again in `play.options`. The gauge, the lane arrangement and the hi-speed were among them.
- Values that the rest of the file gives were written beside it: the number of notes, the changes an option made, the percentage of a judge rank, an order number on each input.
- How a play ended was spread over four fields, some combinations of which meant nothing.
- The replay recorded the release of beatoraja's rules, but not the version of the other sources' rules, although a play can use a gauge or lane option of any source.
- Some values were not checked. A flag written as `"yes"` was read as a flag.

A course replayed in the player had a similar problem. The player decided again, by the rules of the course gauge, whether the run went on after a stage, so it could stop at another stage than the recorded run.

## Decision

**Each fact of a play has one place, and a reader refuses a second one.** An option with a field of its own is not in `play.options`, and a replay that names it there is refused. `play.options` and `play.optionChanges[].values` keep open names for the options no result depends on. Every other name and value in the file is checked.

**What the file gives is not written beside it.** The count of notes, the conversions of the long-note options and the percentage of a rank are computed from the notes and from the values the chart wrote. Three facts that the notes can no longer show stay: the number of mines REMOVE took away, whether scroll REMOVE changed anything, and whether EXTRA NOTE did. They decide whether a play counts as assisted. The Scoreboard compares the first two with the chart.

**A NONSTOP run is stored as the one play it was.** The course replay holds that play, where each stage sat in it, and the stage of each note. A reader that wants a stage alone cuts it out of the play. Converting one recorded run to this shape took the file from 1,143,275 to 575,673 bytes.

**`play.rules` names every rule a play ran on:** its ruleset, the version of every source's rules, and the revision of the long-note semantics. A replay of other rules is refused, and the error names the version. When a source's rules change, its version changes, and the old rules can be kept for the replays that name them ([ADR 0070](./0070-beatoraja-release-rules.md)).

**`play.end` says how a play ended**, with one of four reasons, and with a time where the player gave it up.

**`results` is a cache of the engine's own result.** A reader without it judges the play again. The player may show the stored result; the Scoreboard never reads it.

**A course is played back as its run went.** Playback goes on after a stage when the replay holds the play of the next one.

**The version is a [semantic version](https://semver.org/), `0.0.0`**, as in Be-Music JSON. The number `0` is refused, because it belongs to the earlier shape.

The alternatives were:

- **Keep both places and check that they agree.** Every reader would need the check, and a file could still be written wrong.
- **Compute the three remaining facts too.** This needs the source chart. A replay does not contain it, and the terminal player re-judges from the replay alone.
- **Store the stages of a NONSTOP run and rebuild the play from them.** The gauge and the combo run on between the stages, and an input near a border would have to be given to one of them for good.
- **Read the earlier shape as well.** The format is not stable, and [ADR 0072](./0072-versions-start-at-zero.md) keeps no code that converts old data.

## Consequences

- Replays recorded before this change cannot be opened, judged or submitted any more. Nothing deletes them. Results the Scoreboard has stored stay as they are, but their replays can no longer be played or used as a ghost.
- The Scoreboard is released before the player, as for every new field ([ADR 0075](./0075-replay-unknown-fields.md)). Until the new player is released, submissions of the old one are refused.
- The Scoreboard refuses a replay that understates what REMOVE did to the mines or the scroll, where it compares the replay with the chart ([Verification layers](../scoreboard.md#53-verification-layers) lists the plays it cannot compare). A play with EXTRA NOTE is not compared, and ranks as assisted when it says it changed something.
- A submission is identified by the chart, the ruleset, the gauge, the end and the inputs, named one by one, and a play without a press by the date it was recorded on. A later change of the format does not change the identity of a play.
- An option that gets a field of its own later has to leave `play.options` in the same change. The list of such options is in `replay/options.ts`.
