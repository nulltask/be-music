---
'@be-music/app-registry': minor
---

Add production limits to the Registry.

- Uploads, publications, reports, searches, new drafts and job retries are rate-limited per Account (or address when signed out) and answer 429 `rate-limited` with `Retry-After`. A report sent from the report page and a draft started in any way count toward them too.
- An Account starts at most 100 drafts a day (429 `draft-quota`), updates of published registrations and drafts deleted since included.
- The Registry prepares four drafts at a time, two of them for one Publisher, retries included; `PREPARES_IN_TOTAL` and `PREPARES_PER_PUBLISHER` change the numbers. A registration sent from its page waits for a free slot, and a preparation asked for directly over the limit answers 429 `too-many-jobs`.
- Uploads left unfinished for 24 hours are aborted hourly.
- A moderator can pause the intake from the admin page or `PUT /v0/admin/intake`, which refuses new uploads, scans and preparations and starts no queued job.
