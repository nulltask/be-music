[Japanese version](./0078-one-judge-for-plays-and-replays.ja.md)

# 0078: Judge a replay with the judge of the play

## Context

A replay stores the inputs and settings of a play, not its judgments. The result screen, the gauge graphs, ghosts, best records and the Scoreboard judge it again. Until now a second program did that: `replay/simulate*.ts` had its own event queue and wrote out every rule of the judge core once more. It chose the note a press goes to, scheduled misses, mines and Hell Charge ticks, held releases back, and ended the play.

Two programs for one set of rules kept drifting apart. Comparing plays with their re-judging on generated charts found a new difference again and again, each in a rare combination of rules, and each fixed on one side or the other.

Charts with KaleidBeat's `#CONDITIONAL` blocks made it worse. The judge core runs the blocks as the play goes. The simulator had only the notes as the play left them, and worked out from hints in the replay what a press before a block had met. Each new combination needed another hint (`movedFrom`, `absence`, `decidingBlock`, `undecided.noteTimesUs`, `undecided.unjudgedTimesUs`), and the replay grew a field for each symptom.

## Decision

**Re-judging runs the judge core.** `replay/replay-judge.ts` builds the state of the core from the notes, the settings and the rules a replay holds, feeds it the recorded inputs, and reads the result from the effects the core reports. It says nothing about how a note is judged. The simulator is deleted. `simulateReplay` and the other public functions stay.

**A replay records what each block did, not what a press met.** The notes as the play first laid them out (`chart.arrangedNotes`) carry the changes each block made to them. Re-judging starts from these notes and runs the blocks with the code of the play, `core/conditional-play.ts`. The hints are no longer written, and the ones no release had are gone. The fields are described in [Replay format](../replay.md#effective-chart-display-options).

**Changes that no press can tell are left out,** so that a replay does not grow with every tempo change behind a block: a move between places more than a second of chart time behind the next block, and a move of a note that no block can bring in again. A note still in play at the end keeps the last of its moves. The changes therefore lead to the notes the play ended with (`chart.notes`), and the Scoreboard checks that they do: it compares those notes with the chart, but judges the notes the changes give.

The alternatives were:

- **Keep both and go on comparing them.** This is what the project did. It finds differences after they are written, one combination at a time.
- **Share more of the rules.** The windows, the note selection and the gauge were shared already. The differences were in the order of events and in state, which a shared function does not cover.
- **Record the judgments and trust them.** Re-judging under another ruleset needs the rules, and the Scoreboard must not take a player's word for the result.
- **Store the chart in the replay and resolve the blocks again.** A replay would carry every branch of the chart, and a change to the resolver would change old plays.

## Consequences

- A rule changed in the core changes the play and its re-judging together. What can still go wrong is what the replay records, so the tests compare a play with the re-judging of its replay.
- A defect of the core is no longer visible as a difference between the two. The behaviour of the core is held by its own tests against the references.
- Re-judging takes longer than before, about 1.3 to 1.6 times in the measured charts, because the core also reports effects that only a play needs.
- Replays of charts without blocks are judged as before. A replay of a chart with blocks that an older version recorded has no `changes`. It is judged with the notes as the play left them, so a press close to a block can get another judgment than in the play. Such replays keep the result recorded with them.
- An older reader refuses a replay with the new fields ([ADR 0075](./0075-replay-unknown-fields.md)). The reader and the Scoreboard have to be released before or together with the player that writes them. The versions stay at 0 ([ADR 0072](./0072-versions-start-at-zero.md)).
