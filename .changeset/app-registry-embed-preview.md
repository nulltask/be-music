---
'@be-music/app-registry': minor
---

A track page previews its newest release in Be-Music Play's embed, in an iframe, above the add-on section, and shows the iframe code to paste into another page. A prepared draft's page plays its preview in the same embed: the frame loads `/drafts/{id}/preview-embed`, which redirects to the embed with a fresh preview link each time, so a page left open never frames an expired one. A Package's page embeds all its entries in one Be-Music Play embed (`?catalog=`), with the iframe code to copy, and its edit page plays the draft's entries before they are published, through `/packages/{id}/preview-embed` and an hour's link to `/preview/packages/{token}/catalog.json`, which stops once the draft changes. `GET /v0/releases/{releaseId}/manifest` serves a release's manifest by its ID alone, as the embed's `?release=<release ID>` shortcut reads it; it answers as the manifest's own URL does, 404 for a private or unknown release and 410 for one taken down.
