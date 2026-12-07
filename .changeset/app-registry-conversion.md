---
'@be-music/app-registry': minor
---

Export prepared drafts for Bemuse and convert their sounds in a Container: when the rights allow Bemuse delivery, the preparation writes the BMS charts in 5K or 7K, their sounds as Ogg Vorbis packed into `.bemuse` chunks, `assets/metadata.json` and `bemuse-song.json`, lists the export as `distributions.bemuse`, and serves it from the preview with a `bemuse.ninja` link. Sounds that are not Ogg are converted by FFmpeg in a Container with no network, driven by a Durable Object, and each conversion is stored so a rerun converts only what is left. Jobs run as Workflow instances where the Workflow is bound and renew their lease while they work.
