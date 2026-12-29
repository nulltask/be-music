---
'@be-music/app-registry': patch
---

A new Artist whose handle another Artist still showed was refused with 409, and an existing one kept its old handle, until the other account opened the Registry again. The handle now goes to the account that holds it in Accounts, and the other Artist moves to its account's present handle, or to its own ID when it has none to take.
