---
'@be-music/app-registry': minor
---

The report form shows which track the report is about. A rights report no longer requires the contact, the rights holder's name, the work and the basis of the right, in the form or in `POST /v0/reports`; the form keeps the last three in a folded section. Each field says what is wrong with it, and what was typed stays. A rights report says before sending that it stops the track's distribution. After sending, the page links back to the track, or to the track list when the report stopped the track.

A report page for a track that does not exist, or that the reader may not see, now says so instead of showing a form.
