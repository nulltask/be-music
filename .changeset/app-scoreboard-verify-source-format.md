---
'@be-music/app-scoreboard': patch
---

Refuse a score whose replay names another chart format than the chart has. A play of a BMS chart with `#DEFEXRANK` could be sent as a play of a bmson chart, and was judged with wider windows. Scores of bmson charts sent from now on are kept under a new fingerprint, apart from earlier ones.
