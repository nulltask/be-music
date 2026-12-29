---
'@be-music/player-engine': patch
---

Refuse to stitch a NONSTOP course that would last for days. A chart with a tempo of 0 or a measure of extreme length, which only a hand-made JSON chart can have, kept `prepareNonstopCourse` running without end; it now throws a `RangeError`.
