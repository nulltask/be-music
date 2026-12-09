---
'@be-music/app-registry': patch
---

Make a draft playable sooner after its upload:

- An upload bundle computes each file's SHA-256 as it arrives, so the scan reads only the charts among them; a draft of 600 keysounds scans in under a second instead of 17.
- The scan reads, the preparation copies and the bundles and Bemuse chunks read six files from R2 at once instead of one by one, and the web and Bemuse conversions keep two files in flight per converter instance; the same draft prepares in about a quarter of the time.
- The upload page sends three parts of a large file at once instead of one after another.
