[日本語版](./0068-play-starts-before-its-chart.ja.md)

# Start a play before its chart instead of moving the chart

## Context

A note at the very start of a chart leaves no time to see it coming and no early side to press it on. LR2 and beatoraja make room by moving every object of the chart later, LR2 by one measure and beatoraja so that the first note comes at 1000 ms. Both rewrite the chart as they load it.

Much of Be-Music needs the chart as written. The fingerprints, the Scoreboard's chart verification, ghosts, HS-FIX, the BPM range, PRACTICE ranges, the lane options and NONSTOP stitching all read the chart, and a replay is compared with its source chart. A first implementation rewrote the chart as LR2 does. Each of those readers then had to know about the added measure and take it off again, and each one that did not was a bug.

## Decision

The chart is never changed. A play can start before the chart's second 0: `PlayerPlaySettings.openingMeasureSeconds` says how long before, in chart time, and the play clock runs from that negative second. Time 0 is the chart's own start under every option, and beats before it are negative and run at the header BPM.

Hosts find the length with `resolveOpeningMeasureSeconds`, which applies LR2's rule and LR2's length of one measure. The engine takes any positive length.

A replay records the length as `play.openingMeasureUs`. Its other times stay on the source chart's clock, so those from before the chart are negative.

## Consequences

- Code that reads the chart, or compares a replay with it, needs no knowledge of the blank measure.
- Code that follows the play clock must accept negative seconds and beats, and must take the start of the play from `chartStartSeconds` rather than assume 0.
- The chart modifiers of LR2 and beatoraja see the time those players add; Be-Music's do not. The differences are listed in [Note at measure 0](../play-options-modifiers.md#note-at-measure-0). LR2's ADD MINES measures from the start of the play, so it is given that start.
- beatoraja's timed margin, if it is ever offered, needs only another length.
