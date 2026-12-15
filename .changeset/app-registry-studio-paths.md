---
'@be-music/app-registry': patch
---

Studio's lists now live under `/studio`: the tracks at `/studio/tracks`, and the Packages, Courses, difficulty tables and archived registrations at `/studio/packages`, `/studio/courses`, `/studio/tables` and `/studio/archived`. The `/registrations` paths are gone, without redirects. The registration API (`POST /v0/registrations`) is unchanged.
