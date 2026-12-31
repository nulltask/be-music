---
'@be-music/app-dashboard': patch
---

Accounts now writes every column of its API resources over the rows an earlier version left, as it already did for its clients. Only the audience followed the code before, so a scope or a token lifetime changed in a release would have held on a new database and not on a deployed one, where every sign-in that asks for the new scope would have failed.
