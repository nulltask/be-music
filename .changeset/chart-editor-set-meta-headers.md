---
'@be-music/chart-editor': patch
---

Fix edits that an export lost or changed:

- `set-meta` had no effect on a bmson chart: the export wrote the old title, BPM, level, total and other `info` fields.
- `set-meta` had no effect on a BMS header with a field of its own, such as `#VOLWAV`, `#LNTYPE` or `#PLAYER`, and wrote a second `#BANNER` line.
- A chart with a negative initial `#BPM` was saved with `#BPM 130`, even without an edit. `set-meta` takes a negative BPM for a BMS chart too.
