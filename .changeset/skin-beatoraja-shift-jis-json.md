---
'@be-music/skin-beatoraja': patch
---

A JSON skin saved in Shift_JIS loads. One with a character such as 表, whose second byte is a backslash, was reported as invalid JSON and left out of the theme.
