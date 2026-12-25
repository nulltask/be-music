---
'@be-music/app-play': patch
---

Fix the built-in skin starting with fallback fonts, its labels cut off at the end: the Google Fonts stylesheet was added only once the player ran, so the wait for the fonts found none and ended at once. The player now bundles Orbitron and M PLUS 1p and serves them itself, so they also show in local-only mode, and an installed player keeps their files across updates instead of downloading them again.
