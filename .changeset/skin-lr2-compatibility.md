---
'@be-music/skin-lr2': minor
---

Read and resolve LR2 skins closer to LR2 and OpenLR2, checked against the skins people use:

- Read a skin for the state its scene starts in: `readLR2SkinForState` evaluates the `#IF` rows on the ops that hold at that moment, and `loadedLR2Skin` returns the skin as it was loaded.
- Go by the innermost `#IF` alone, as LR2 does. Skins set one `#IF` after another without an `#ENDIF`, and every block after the first one that did not hold was dropped: a result screen stayed black with the BGA size on EXTEND, and a rank's background was missing.
- Answer the same ids on every screen. The decide, play and result states resolve the best record, the charts of the folder, the target, the options, their buttons and the course, and the id tables name every op, number, timer, slider, button and bar graph (`LR2_BARGRAPH`) LR2 has, with OpenLR2's own (FAST / SLOW, LIFT, lane arrangements).
- Recognize a skin written for beatoraja (`LR2Skin.dialect`) and read beatoraja's columns in it: negated conditions, digit padding and spacing, gauge parts and `#SRC_GROOVEGAUGE_EX`, judgments for up to three places and the states of a `#SRC_BUTTON`. Its graphs of the notes, the BPM and the timings (`#SRC_NOTECHART`, `#SRC_BPMCHART`, `#SRC_TIMING_1P`, `#SRC_TIMINGCHART_1P`) are in `LR2Skin.beatorajaCharts`.
- Drop draw conditions on the elements LR2 never checks them for, where a stray value hid judgments, gauges, lines or graphs.
- Take the default file of a `#CUSTOMFILE`, else the first in name order, and pick the canvas by the size the full-screen destinations cover, so 640×480 skins with far slide-ins keep their size.
- Keep the canvas a skin was loaded with in every state a scene reads it for. The size OpenLR2 reads from an `#INFORMATION` row counts too, and one declared in a file the skin includes does not, as in OpenLR2 and beatoraja: Colorbleed's select screen was drawn at a third of its size.
- Place each level, lamp, rank and rival image of a bar at its own destination (`#DST_BAR_LEVEL`, `#DST_BAR_LAMP` and the rest by index), as LR2 does. In `LR2BarLayout`, `LR2BarLevelPart`, `LR2BarLampPart`, `LR2BarRankPart` and `LR2BarRivalPart` carry it and replace `LR2BarLevelSource`, `LR2BarLampSource`, `LR2BarRankSource`, `LR2BarRivalSource` and `LR2BarRivalLampSet`.
- Read `#BAR_AVAILABLE,from,to` as the range of bars a click moves the focus to. `LR2BarLayout.available` is `{ from, to }`, or `undefined` without the command, instead of a number.
- Swap every part of a skin with a `#FLIPSIDE` in its own file, not in one it includes, and read `#SCRATCHSIDE`, `#NOBGA`, `#SCENETIME` and `#CUSTOMFOLDER`.
- Tell the lane an auto scratch plays on the 2P side too (`isLR2AutoLane`), for its `#SRC_AUTO_*` notes.
- Leave a theme without a play skin without one. A theme of a decide skin alone was played on that skin, with nothing but notes on the screen.
- Read a skin with the `#CUSTOMOPTION`, `#CUSTOMFILE` and `#CUSTOMOFFSET` values a player picked (`readLR2SkinWithConfig`, `LR2SkinConfig`), and draw RANDOM afresh each time a scene reads the skin.
- Show what the player has done and set: the judgments, score, clears and fails of the best record, the totals over every play, the options a chart was cleared with, the volumes (57-59) and the replay save rule (text 81).
- Show the internet ranking and the rival of a chart, with the rival's lamp beside the player's on the bars.
- Answer more buttons (13, 14, 19, 76, 77, 83, 90, 200-209 and 331), and say where the pointer holds a slider and what it sets there (`resolveLR2SliderGrip`, `resolveLR2SliderChange`, `resolveLR2ListSlider`).
- Read `#HELPFILE` (`readLR2HelpFile`) and the bar titles for new charts (`isLR2NewChart`).
- Read the rest of beatoraja's commands on a skin written for it: the lane covers and LIFT, image sets, number ranges, missed and growing notes, PMS characters, bar labels, trophies and graphs, and its built-in offsets and Judge Detail option.
