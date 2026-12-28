---
'@be-music/app-scoreboard': patch
---

A chart file's SHA-256 and MD5 now name a chart for everyone only once they are confirmed: two players who are not guests report the same chart, or the Registry has read the file. Until then a player's report counts on that player's own table progress and chart pages alone. Difficulty-table listing, the BMS Search lookup and the answers to the Registry use confirmed files only, and the Registry's reading overrides the players'. Existing files are kept where two such players reported them.
