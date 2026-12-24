---
'@be-music/player-browser': patch
---

Fix labels and figures cut off at their right edge in Synesthesia when its web fonts finish loading after the first frame. The skin kept the text widths it had measured with the fallback face; it now measures and draws the text again once a font arrives.
