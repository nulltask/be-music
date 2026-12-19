---
'@be-music/chart-writer': patch
---

Write KaleidBeat's headers and `#CONDITIONAL` blocks back, and write a `.bmd` chart in its own dialect with base-62 object IDs.

Keep `#8K` on BMS output and pack declared 4K, 6K and 8K lanes into generic bmson keyboards. Reject unmapped lane objects to prevent silent loss.

Preserve positive numeric selection BPM overrides when converting between BMS and bmson.

Preserve `#TARGETHASH` as `info.target_hash` on bmson export.
