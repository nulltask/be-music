---
'@be-music/app-play': patch
---

Load the Library sooner. The catalogs the player subscribes to, the releases whose charts their catalogs do not tell, the external manifests, and the releases of a Course's missing stages were each read one after another; a few are now read at once, and listed in the same order as before. When a release of a Course cannot be read, the reads of the others stop.
