---
'@be-music/player-browser': patch
---

Fix a play that stayed at its first second on iOS. Safari starts a play's audio only once the finger that opened the play is up, and the play waited for a start that never came: its audio now starts at the next touch, key or click unless the play is paused. A play prepared earlier, such as an embed's replay, starts its audio when it is started.
