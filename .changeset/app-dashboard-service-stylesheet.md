---
'@be-music/app-dashboard': patch
---

The Dashboard and Accounts pages link their stylesheet instead of inlining it: every page was about 240 KB of CSS, and browsers now keep the file, which is named after its content hash, for a year.
