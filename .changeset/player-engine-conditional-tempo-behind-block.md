---
'@be-music/player-engine': patch
---

Fix the tempo behind a second KaleidBeat `#CONDITIONAL` block, which could fall back to that of the first block's `#DEFAULT` branch, so the notes and sounds came at the wrong time. It happened when every branch of the first block reached the second one at the same time but at another BPM, and the `#DEFAULT` branch of the second changed the BPM right at the block: that change hid the difference. The tempo of the branch taken now goes on until the next change in play.
