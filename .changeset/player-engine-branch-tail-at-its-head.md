---
'@be-music/player-engine': patch
---

Re-judge a long note as the tap it was played as when a `#CONDITIONAL` branch takes its end back to its start. The replay held it as a long note, so re-judging could give another judgment, such as no late BAD under LR2. The replay now marks such a note with a `playedEndTimeUs` equal to its `timeUs`.
