---
'@be-music/app-play': minor
---

A play link (`?release=`) takes a release ID as well as a manifest URL, opens on the chart `chart` names by its chart ID, and on the built-in select screen opens in the Package's or creator's folder `from` names. It opens once the library is listed, so a chart already in the library opens on its own row, and it leaves the address once read, so a reload does not load it again. A release that does not open now says why in a dialog over the select screen (not found or private, taken down, unreachable, no playable chart, or a manifest or file that is not valid), with Try again when the failure may pass. The embed's `chart` also takes a chart ID.
