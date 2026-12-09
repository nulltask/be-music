---
'@be-music/app-registry': patch
---

Scan and prepare drafts several times faster: the scan reads, the preparation copies and the bundles and Bemuse chunks read six files from R2 at once instead of one by one, and the web and Bemuse conversions keep two files in flight per converter instance, so a draft of 600 keysounds scans in about a fifth of the time and prepares in about a quarter.
