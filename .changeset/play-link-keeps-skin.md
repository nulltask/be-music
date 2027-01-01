---
'@be-music/app-play': patch
---

A Registry play link keeps the LR2 or beatoraja skin in use:

- The select screen opened with the built-in skin and changed once the saved skin had loaded. The link now waits for the skin, for 10 seconds at most together with the library.
- When the browser asked for permission to read the skin's folder again, nothing on the select screen said so. A tab there now reconnects the folder.
- Reconnecting a folder could ask whether to apply its skin and move the cursor off the linked chart. It now brings back the skin picked before and leaves the cursor where it is.
