---
'@be-music/skin-beatoraja': patch
---

A JSON skin loads about a third faster, and picking the default files of a skin and placing its judge words and combo numbers take a third to a half of the time: the passes over a skin copy a list only where an entry changes, its header is copied as the plain JSON it is, a wildcard is matched without a pattern made for each folder, and a judge's destinations are copied once instead of once for each condition.
