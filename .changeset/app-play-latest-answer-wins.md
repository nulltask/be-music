---
'@be-music/app-play': patch
---

The player keeps showing who is signed in while the Scoreboard cannot be reached, and the Submit switch stays as the player set it. Signing out shows at once, also when the account cannot be read afterwards.

The theme picked last is the one that stays. A large theme picked or dropped first could finish loading after a small one picked next and replace it, or leave its music on it.

A sort by the Scoreboard's records counts the play just sent. When the play was sent while the folder was being sorted, the order from before it was kept for the folder's next sorts. A list of rivals read earlier no longer replaces one read later either.
