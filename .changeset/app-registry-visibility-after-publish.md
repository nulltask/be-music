---
'@be-music/app-registry': minor
---

A published Release, Package, Course or difficulty table can now be made private, and public again, from its page or through `PUT /v0/{releases,packages,courses,tables}/:id/visibility`; before, a visibility was fixed once published. The change takes effect at once and leaves search, lists and catalogs; Packages, Courses and difficulty tables also keep it for their next publication.
