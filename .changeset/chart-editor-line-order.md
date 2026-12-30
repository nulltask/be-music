---
'@be-music/chart-editor': patch
---

Fix a note added at the place of another one not playing where the chart has several lines for that measure and channel, or a `#RANDOM` branch has one. The added note now counts as the last line of the file, in Be-Music JSON and in the BMS written from it.
