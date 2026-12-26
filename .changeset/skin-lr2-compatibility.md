---
'@be-music/skin-lr2': minor
---

Read and resolve LR2 skins closer to LR2 and OpenLR2, checked against the skins people use:

- Read a skin for the state its scene starts in: `readLR2SkinForState` evaluates the `#IF` rows on the ops that hold at that moment, and `loadedLR2Skin` returns the skin as it was loaded.
- Go by the innermost `#IF` alone, as LR2 does. Skins set one `#IF` after another without an `#ENDIF`, and every block after the first one that did not hold was dropped: a result screen stayed black with the BGA size on EXTEND, and a rank's background was missing.
- Answer the same ids on every screen. The decide, play and result states now resolve the best record, the charts of the folder, the target, the options, their buttons and the course, and the id tables name every op, number, timer, slider, button and bar graph (`LR2_BARGRAPH`) LR2 has, with OpenLR2's own (FAST / SLOW, LIFT, lane arrangements).
- Recognize a skin written for beatoraja (`LR2Skin.dialect`) and read beatoraja's columns in it: negated conditions, digit padding and spacing, gauge parts and `#SRC_GROOVEGAUGE_EX`, judgments for up to three places and the states of a `#SRC_BUTTON`. Its graphs of the notes, the BPM and the timings (`#SRC_NOTECHART`, `#SRC_BPMCHART`, `#SRC_TIMING_1P`, `#SRC_TIMINGCHART_1P`) are in `LR2Skin.beatorajaCharts`.
- Drop draw conditions on the elements LR2 never checks them for, so stray values no longer hide judgments, gauges, lines or graphs.
- Take the default file of a `#CUSTOMFILE`, else the first in name order, and pick the canvas by the size the full-screen destinations cover, so 640×480 skins with far slide-ins keep their size.
- Keep the canvas a skin was loaded with when a scene reads it again. An HD skin without a `#RESOLUTION` could turn into a 640×480 one in a state that shows few elements, such as 3R's decide screen on a chart without a stage file. The size OpenLR2 reads from an `#INFORMATION` row counts too.
- Swap every part of a `#FLIPSIDE` skin, and read `#SCRATCHSIDE`, `#NOBGA`, `#SCENETIME` and `#CUSTOMFOLDER`.
- Leave a theme without a play skin without one. A theme of a decide skin alone was played on that skin, with nothing but notes on the screen.
