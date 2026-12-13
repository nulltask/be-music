---
'@be-music/app-registry': patch
---

Stop storing a release's ZIPs: the preparation now stores a small index of the original and compact ZIP, and the Delivery Worker makes the ZIP from the files' blobs as it is downloaded, with byte ranges and the same SHA-256 as before. A ZIP was a second copy of every file of its release, the largest class of stored bytes. ZIPs stored by earlier preparations are still served as they are.

Keep new bundled originals and converted audio and images in their delivery bundles. Individual downloads, repeat uploads and ZIPs read the corresponding byte range, saving a second copy of each file while preserving existing URLs.
