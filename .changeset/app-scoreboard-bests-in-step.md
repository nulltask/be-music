---
'@be-music/app-scoreboard': patch
---

A hidden play or course run no longer stays in the rankings when the database fails while it is being hidden, and a play sent while another is being hidden, shown or merged is no longer lost from the personal bests. Every change to a play now recomputes the player's bests from the stored plays in the same transaction, and a migration repairs the bests that were stored wrong.
