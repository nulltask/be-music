---
'@be-music/player-engine': patch
---

`createRandomMixCourse` makes its course in one pass instead of making it and then setting one connection again to write them all. `finishCourseDraft` gives the default connection after every stage of a draft longer than the five charts LR2's course maker takes, as a RANDOM MIX needs; the course of a shorter draft is unchanged.
