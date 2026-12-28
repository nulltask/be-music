---
'@be-music/chart-parser': minor
---

Add the `conditionalBranches` option to `resolveBMSControlFlowWithDraws`: it keeps the objects of every KaleidBeat `#CONDITIONAL` branch, each tagged with its block and branch, and lists the blocks in `bms.conditionalBlocks`. Nested branches keep the tags of the branches around them, and the measure lengths (channel 02) of a branch stay with it. Be-Music JSON keeps all of this. The conditional reversal paths stay with the default chart and with chart JSON.

Read a bmson chart's KaleidBeat `conditional_blocks`, in order of `y` whatever order the document has them in:

- The sound, key and mine channels, the `bpm_events`, `stop_events` and `scroll_events`, and the KaleidBeat fields of each branch are read as the document's are, and every branch's sounds get WAV slots.
- The `default` branches play like the chart's own objects. The `conditionalBranches` option adds the other branches, tagged, and lists the blocks as for BMS.
- Be-Music JSON keeps the other branches in `bmson.conditional`, and reading it back restores them, so an edited chart is written to bmson with every branch once.

Add `resolveUndrawnControlFlow`, which builds the chart a song list shows before any draw: the unconditional content plus the `#DEFAULT` branches of the KaleidBeat `#CONDITIONAL` blocks outside every `#IF` / `#SWITCH`. A chart without `#CONDITIONAL` is returned as it is.
