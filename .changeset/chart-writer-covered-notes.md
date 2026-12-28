---
'@be-music/chart-writer': patch
---

Write notes that share a lane with a long note so that the output plays as the chart does. A note that a long note covers is no longer written as a judged note: its sound goes to the background from bmson to BMS, and it is left out from BMS to bmson. For an LRX chart or Be-Music JSON, whose notes under a long note are judged, the long note now ends one pulse before the next long note or the tap at its end, and a tap inside it plays in the background; `long-note-overlap` reports both, in either direction.

Keep the order of the sound channels when an edited bmson chart is written. The channels followed their first notes before, which could change the note that is judged where several share a place.
