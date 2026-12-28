---
'@be-music/player-engine': minor
---

beatoraja's automatic judge timing follows beatoraja 0.9.0: each hit adds a 30th of its offset and every whole millisecond moves the timing at once, within ±500 ms. Offsets under 15 ms never moved it before.

`adjustBeatorajaJudgeTiming` takes the correction left over from the hits before, from the new `createBeatorajaJudgeTimingCorrection`.
