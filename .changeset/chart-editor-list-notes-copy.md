---
'@be-music/chart-editor': patch
---

`listNotes` copied the whole chart, its headers and `#WAV` table included, to return some of its events. It copies only the events it returns: listing one measure of a chart with 2,000 notes and 700 keysounds takes about a tenth of the time.
