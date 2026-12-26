---
'@be-music/app-scoreboard': patch
---

Two plays of one chart sent at the same time, or two runs of one course, could leave the lower one as the best and count one play fewer. Each submission now merges into the stored best where it is written, so the order they land in does not matter, and the returned rank and update follow what was stored.

A guest's plays could stay out of the bests of the account they were linked to when a request failed partway through the merge. The next request now finishes it.

The return path of the ruleset and language switches goes to the front page when a browser would read it as another site's address.
