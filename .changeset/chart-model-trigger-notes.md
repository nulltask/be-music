---
'@be-music/chart-model': patch
---

A resolved chart lists the sounds of the notes it judges. Its `sampleTriggers` worked the judged notes out again from the chart alone, without the play variant, file name or foot pedal the chart was resolved with, so where channel 17 or 27 is an ordinary key, a long note that takes the place of a tap of the same sample had no entry and the tap had one. The notes are now worked out once, which also resolves a chart with notes at one place sooner.
