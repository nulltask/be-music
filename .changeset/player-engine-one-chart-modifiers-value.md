---
'@be-music/player-engine': minor
---

Keep the options that change the chart in one value on the prepared chart, `PreparedPlaybackChartData.modifiers`. The chart preparation, the engine, the replay recorder and the check of a host's chart each had a list of their own, and they had drifted apart: the engine accepted a chart prepared without the picked `NANASI_ADD` mines, `LEGACY` or `REMOVE` long notes, long-note rate or LR2 mania options, and the replay recorded the first three for a chart that did not have them. The engine now throws a `RangeError` that names the option. A host that passes `preparedChart` can leave these options out.

`modifiers` replaces `scrollModifierApplied`, `scrollSection`, `scrollRate`, `sevenToNinePattern`, `sevenToNineType`, `sevenToNineThresholdBPM`, `lr2ExtraLevel`, `extraNoteDepth`, `extraNoteScratch`, `longNoteModifierApplied`, `longNoteModifierRate`, `longNoteOverrideApplied` and `mineModifierApplied`. `removeSessionMines` takes only the prepared chart, and `ChartLaneArrangementOptions` has no `battleMode` any more.

Add `resolveChartModifiers`, `readRecordedChartModifiers`, `resolvePracticeChartModifiers`, `withoutIdleChartSettings` and the types `ChartModifiers`, `PickedChartModifiers` and `ChartModifierOption` to `@be-music/player-engine/lanes`.

Give the 2P player of LR2's two-player BATTLE the mines of the 1P when the engine prepares the chart itself, as LR2 does where both sides have the same lane option.
