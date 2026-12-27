---
'@be-music/chart-writer': minor
---

Charts written after an edit, or converted between formats, could play differently from the chart they came from. They now keep:

- every sound stacked at one position on the BGM channel, where all but the last were lost
- the length of `#LNTYPE 2` long notes, whose lines were written on a coarser grid
- the source lines and the case of the ids of a `#BASE 62` chart
- the banner, back image and preview, and edits to them, also between BMS and bmson
- all digits of BMS numbers, where a very small measure length became 0
- LRX long notes, which became taps in BMS and bmson
- the timing of two `#STOP`s at one position, which added up in bmson
- an edited measure length of a bmson chart, whose bar lines stayed where they were
- the note that is played where several share a lane and time: a bmson tap could become a long note in BMS, and a BMS long note with a tap at its start became a tap in bmson
- the total length of bmson stops on one pulse, of which only one reached BMS
- the sound of each bmson long note that starts where another ends, as LR2 and Be-Music read the chart
- the end sound of a `#CNOBJ`, `#HCNOBJ` or `#HLNOBJ` long note, which became a note of its own in bmson

BMS holds one note at a time on a lane, so two more changes are now reported when a bmson chart is written as BMS. The other sounds layered on a note play in the background instead of being lost (`layered-note`), and a long note that runs into the next one on its lane ends where that starts, instead of pairing up with it wrongly (`long-note-overlap`).

A bmson stop that is not a whole number of 1/192 measures lost its fraction in BMS, and one shorter than that turned into a negative stop. It is now rounded to the nearest whole number of at least 1 and reported as `stop`.

`stringifyBMS` takes `charset`, the encoding the text is written in, and names it on the chart's own `#CHARSET` line. `bms-stringify` passes UTF-8, as a chart that declared Shift_JIS came out garbled.
