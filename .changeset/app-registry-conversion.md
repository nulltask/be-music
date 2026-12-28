---
'@be-music/app-registry': minor
---

Export prepared drafts for Bemuse. When the rights allow Bemuse delivery, the preparation writes the BMS charts in 5K or 7K, their sounds as Ogg Vorbis packed into `.bemuse` chunks, `assets/metadata.json` and `bemuse-song.json`, and lists the export as `distributions.bemuse`. The export packs the download profile's Vorbis where there is one instead of converting each sound again. A registration's page lists the charts left out of its export by reason, before and after publishing, or says why there is no export at all.

Files are converted by FFmpeg in a Container with no network, driven by a Durable Object, and each conversion is stored so a rerun converts only what is left. The Container is built on Chainguard's wolfi-base, pulled from cgr.dev, so a deploy does not depend on Docker Hub's limit on anonymous pulls. Jobs run as Workflow instances where the Workflow is bound and renew their lease while they work.
