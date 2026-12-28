---
'@be-music/player-engine': minor
---

Follow beatoraja 0.9.0 instead of 0.8.9 where the two differ. A replay names the beatoraja release whose rules it was played by (`play.beatorajaRules`). An older replay names none, is judged by the rules of 0.8.9 and keeps its result.

- The EX-HARD gauge on 5 and 10 keys loses the same amount on every chart. It lost more on a chart with a low TOTAL or only a few notes.
- An LN let go early under the beatoraja rules is judged when its tail passes, and pressing the lane again before then resumes it with the judgment of its head. The release settled it at once. It still does when the chart has another note inside the LN or at its tail, a case beatoraja has no rule for.
- BATTLE AS counts as ASSIST. It was LIGHT ASSIST.
- The automatic judge timing adds a 30th of each hit's offset, and every whole millisecond moves the timing at once, within ±500 ms. Offsets under 15 ms never moved it.
- PRACTICE's LR2 HARD and EX-HARD gauges lose more on a chart of fewer than 1,000 notes. The note count hardly ever counted.
- S-RANDOM PLAYABLE plays a chart whose chords come too fast for its jack threshold: such a chord goes into one of the playable shapes with its jacks. The chart did not start.

`PlayerPlaySettings.beatorajaRules` plays a chart by the rules of a named beatoraja release, and `resolveReplayBeatorajaRules` reads the release a replay was played by. A host that plays a replay back passes one to the other. `adjustBeatorajaJudgeTiming` now takes the correction left over from the hits before as its second argument, from the new `createBeatorajaJudgeTimingCorrection`.
