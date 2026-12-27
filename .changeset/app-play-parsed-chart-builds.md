---
'@be-music/app-play': patch
---

After an update, a tab still running the previous version no longer writes its parsed charts into the new version's cache, which then listed and played those charts as the old version read them. It no longer reads the new version's either.
