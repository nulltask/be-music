---
'@be-music/chart-parser': minor
---

Read a bmson chart's KaleidBeat `conditional_blocks`. Each branch's sound, key and mine channels and KaleidBeat fields are read as the document's are, and every branch's sounds get WAV slots. The `default` branches play like the chart's own objects. `resolveBMSControlFlowWithDraws(json, draws, { conditionalBranches: true })` adds the other branches, tagged, and lists the blocks in `bms.conditionalBlocks`, as for BMS `#CONDITIONAL`.

Read branch-local `bpm_events`, `stop_events` and `scroll_events` using the same pulse conversion and resource tables as the root bmson document.

Be-Music JSON keeps the other branches in `bmson.conditional`, and reading it back restores them, so an edited chart is written to bmson with every branch once.
