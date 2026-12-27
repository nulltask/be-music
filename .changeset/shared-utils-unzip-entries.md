---
'@be-music/shared-utils': minor
---

Add `unzipEntries` in `@be-music/shared-utils/zip`: it unpacks a ZIP and reads the names an archiver wrote without the UTF-8 flag as UTF-8 or Shift_JIS. The rule moves here from the browser player, so the player and the Registry read an archive's names the same way.
