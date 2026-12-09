---
'@be-music/app-registry': patch
---

Make a draft playable sooner after its upload:

- An upload bundle computes each file's SHA-256 as it arrives, so the scan reads only the charts among them; a draft of 600 keysounds scans in under a second instead of 17.
- The scan reads, the preparation copies and the bundles and Bemuse chunks read six files from R2 at once instead of one by one, and the web and Bemuse conversions keep two files in flight per converter instance; the same draft prepares in about a quarter of the time.
- The preparation reads each uploaded file once: it stores and converts the file from the same bytes, looks up earlier conversions in D1 in one query, and makes the bundles of the originals as it reads them. Videos convert while the other files are stored and converted. A package of 1,199 files (473 MiB) prepares in a sixth of the time, with 3,754 R2 calls instead of 12,070.
- The upload page sends three parts of a large file at once instead of one after another.
- A package of a thousand files no longer stops its preparation midway on the Worker's subrequest limit, which the Registry raises.
