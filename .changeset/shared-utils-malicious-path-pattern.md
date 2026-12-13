---
'@be-music/shared-utils': patch
---

Check a malicious asset path (`isMaliciousAssetPath`) with one pattern instead of splitting the path into segments, about five times faster. Asset lookups check every candidate path, so resolving a chart's sounds and images gets faster too.
