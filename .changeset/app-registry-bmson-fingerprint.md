---
'@be-music/app-registry': patch
---

Compute the new fingerprint of a bmson chart, which tells it from a BMS chart judged with other windows, when a release is scanned or a chart file is identified. Releases, Courses and table entries that are already stored keep the old fingerprint, and looking up a bmson chart by the new one does not find them.
