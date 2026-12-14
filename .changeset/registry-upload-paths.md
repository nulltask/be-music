---
'@be-music/app-registry': patch
---

Uploads now accept filenames with decomposed characters, such as Japanese names with a separate voicing mark on macOS. The Registry checks each track for conflicting names before sending files and shows both paths when a conflict occurs.
