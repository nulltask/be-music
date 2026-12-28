---
'@be-music/chart-writer': minor
---

Charts written after an edit, or converted between formats, could play differently from the chart they came from. They now keep:

- every sound stacked at one position on the BGM channel, where all but the last were lost
- the note that is played where several share a lane and time, with the sounds of the others on the BGM channel where the chart plays them: a bmson tap could become a long note in BMS, a BMS long note with a tap at its start became a tap in bmson, and a Be-Music JSON chart, or a BMS chart with notes added in an editor, was written to BMS with the note of the highest object id and without the sounds of the others
- the way a note that a long note of its lane covers plays, which the output had as a judged note: from bmson to BMS its sound goes to the background, and from BMS to bmson it is left out
- the order of the sound channels of an edited bmson chart, which decides the note that is judged where several share a place; the channels followed their first notes
- the length of `#LNTYPE 2` long notes, whose lines were written on a coarser grid
- LRX long notes, which became taps in BMS and bmson
- the source lines and the case of the ids of a `#BASE 62` chart
- the banner, back image and preview, and edits to them, also between BMS and bmson
- all digits of BMS numbers, where a very small measure length became 0
- the timing of two `#STOP`s at one position, which added up in bmson
- the total length of bmson stops on one pulse, of which only one reached BMS
- an edited measure length of a bmson chart, whose bar lines stayed where they were

`onDiagnostic` reports two more changes, where a format cannot hold the notes as the chart plays them:

- `layered-note`: the other sounds layered on a note of a bmson chart play in the background in BMS, instead of being lost.
- `long-note-overlap`: a long note ends one pulse before the next long note of its lane or the tap at its end, and a tap inside it plays in the background. This happens to LRX charts and Be-Music JSON, whose notes under a long note are judged, in BMS and bmson, and to a `#LNTYPE 2` long note that ends where the next note starts, in bmson.

A bmson stop that is not a whole number of 1/192 measures lost its fraction in BMS, and one shorter than that turned into a negative stop. It is now rounded to the nearest whole number of at least 1 and reported as `stop`.

`stringifyBMS` takes `charset`, the encoding the text is written in, and names it on the chart's own `#CHARSET` line. `bms-stringify` passes UTF-8, as a chart that declared Shift_JIS came out garbled.
