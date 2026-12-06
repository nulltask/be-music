---
'@be-music/app-play': patch
---

Fix an automatic recording ending on a bright result screen instead of black when the result screen renders slowly: it now waits for the recorder's fully faded frame before holding black and saving.
