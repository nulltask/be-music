---
'@be-music/app-play': minor
---

Add play links for Be-Music Registry releases. `?release=<release ID | manifest URL>` opens the select screen on the release's chart without starting it or adding it to the library. `chart` names a chart by its chart ID, and on the built-in select screen `from` names the Package, creator or difficulty table whose folder opens. A chart already in the library opens on its own row, and any other is listed in Recent. The link leaves the address once read, so a reload does not load it again.

- The player validates the release's manifest, picks the first profile it supports (it decodes a short Ogg Opus sound to learn whether the browser plays the Opus profile), and checks every file's size and SHA-256, and each chart's MD5, before using it. A chart whose chart fingerprint differs from the manifest's is logged.
- Each bundle of small files is fetched once and its files are cut from it. A chart that needs only a small part of a bundle reads that part with HTTP Range.
- Opening a release, or starting a Registry chart from a list, shows the loading overlay with a Cancel button (or press Escape), which goes back to the select screen. For a release the overlay also counts the charts read. While a play loads, Now Loading moves with the bytes of the bundles, images and videos as they download.
- A release or chart that does not load says why in a dialog over the select screen (not found or private, taken down, unreachable, no playable chart, or a manifest or file that is not valid), with Try again when the failure may pass.
- Files are always asked from the Registry before the player's proxy. A temporary server outage is retried once through another catalog in the library that lists the same issuer, release and chart; a denied or withdrawn release is not.
- Release, asset and preview URLs are validated before they are requested, and download locations are refreshed when catalogs change. Assets are not downloaded when the manifest denies web playback, and a manifest over 8 MiB or slower than 15 seconds is given up. Chart and media downloads keep their own limits.
- Charts are matched by their issuer, release and chart IDs, so two editions of a chart are not taken for each other. A play link whose chart ID the release lacks, and manifest or catalog details that conflict when the history is restored, are refused.
