---
'@be-music/app-registry': patch
---

A Registry tab opened before a deploy no longer shows the new pages with the old stylesheet, which broke the header's spacing and underlines: moving to a page whose stylesheet or script has changed now loads it in full instead of swapping in its body.
