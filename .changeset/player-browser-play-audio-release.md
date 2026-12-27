---
'@be-music/player-browser': patch
---

Release a play's audio when it ends. Its context closed while the low-latency compressors still ran, and the browser then kept both for as long as the page was open, for every play. `AudioBusHandle.dispose()` now returns a promise that resolves once the compressors have ended, or `undefined` when there is nothing to wait for.
