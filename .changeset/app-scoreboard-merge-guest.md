---
'@be-music/app-scoreboard': patch
---

Signing in with an existing account after playing as a guest now also brings the guest's rivals, followers, blocks, event entries and handles to that account. Before, only its scores, course runs, reports and chart files moved, and the rest was deleted with the guest. The merge and the guest's deletion are one transaction, so one that fails changes nothing and the next request does it whole.
