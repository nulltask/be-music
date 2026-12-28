---
'@be-music/chart-editor': patch
---

Fix edits that an export lost or changed:

- `set-meta` had no effect on a bmson chart: the export wrote the old title, BPM, level, total and other `info` fields.
- `set-meta` had no effect on a BMS header with a field of its own, such as `#VOLWAV`, `#LNTYPE` or `#PLAYER`, and wrote a second `#BANNER` line.
- `set-meta` with an empty value left the old one: `#VOLWAV` kept it, and `#BANNER` or `#WAV01` got a second, empty line. It takes the header out now.
- `set-meta option` had no effect on a chart that has an `#OPTION` inside control flow. A new one now follows the others, outside the branches, and an empty value takes out those outside the branches.
- `set-meta` with a `#RANK`, `#TOTAL` or `#DIFFICULTY` that is not a number dropped the one the chart had. It changes nothing now.
- A chart with a negative initial `#BPM` was saved with `#BPM 130`, even without an edit. `set-meta` takes a negative BPM for a BMS chart too.
