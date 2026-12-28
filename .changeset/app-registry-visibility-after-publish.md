---
'@be-music/app-registry': minor
---

A published Release, Package, Course or difficulty table can be made private, and public again, from its page or through `PUT /v0/{releases,packages,courses,tables}/:id/visibility`. The change takes effect at once and a private work leaves search, lists and catalogs; Packages, Courses and difficulty tables also keep the visibility for their next publication. Changing it counts as a change of the draft, so an edit form opened earlier is refused as out of date instead of putting the old visibility back.
