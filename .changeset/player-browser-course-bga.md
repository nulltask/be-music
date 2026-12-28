---
'@be-music/player-browser': minor
---

Add `estimateBGADownloadBytes` and `playSampleRemoteBytes`, by which a host estimates the remote BGA transfers and the known remote sample sizes of a chart without fetching files or loading audio. The BGA estimate counts each referenced file once per chart.
