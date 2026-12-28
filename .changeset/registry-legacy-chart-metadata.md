---
'@be-music/app-registry': minor
---

Accept chart-only add-ons from a public track's page: an author uploads charts for the track, and they play with the main BMS's files. The track's publisher sets the policy in the registration, accepting add-ons after approval unless they choose to publish them automatically or to accept none, and changes it later from the same dialog. The publisher tries, approves or rejects an add-on from the track page. A track that does not accept add-ons shows no add-on section, and `GET /v0/tracks/{id}` leaves out the add-ons of a main BMS that was taken down.
