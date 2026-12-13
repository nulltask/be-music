---
'@be-music/app-registry': patch
---

Store less while preparing a release: bundles of original files are no longer written when no profile delivers them, and the staged copies of the uploaded files are deleted as soon as the preparation has stored them as blobs, instead of when the draft is published or expires.
