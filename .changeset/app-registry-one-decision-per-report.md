---
'@be-music/app-registry': patch
---

When two moderators decide the same report at once, the first decision stands and the other gets a 409. The second one used to be recorded too, and a takedown went through although the report had just been dismissed. A guarded change and what is recorded of it (the audit event, the outbox event, the job it starts) are now one unit that no other statement can come between.
