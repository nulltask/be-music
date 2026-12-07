---
'@be-music/app-registry': minor
---

Add production limits to the Registry. Uploads, publications, reports, searches, new drafts and job retries are rate-limited per Account (or address when signed out) and answer 429 `rate-limited` with `Retry-After`. A moderator can pause the intake from the admin page or `PUT /v1/admin/intake`, which refuses new uploads, scans and preparations and starts no queued job. An Account starts at most 100 drafts a day (429 `draft-quota`). A Publisher prepares one draft at a time, retries included (429 `too-many-jobs`), and uploads left unfinished for 24 hours are aborted hourly.
