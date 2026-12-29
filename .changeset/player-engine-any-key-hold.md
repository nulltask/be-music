---
'@be-music/player-engine': patch
---

Playing back a replay with ANY KEY on a chart with nine lanes, under beatoraja's judgment, could judge a long note otherwise than judging the replay again. There a long note let go too early waits 200 ms for the lane to be pressed again before it is judged. A key that went down again without its release having arrived held the lane of its last press for a moment, and picked up such a long note there, although the new press went to another lane. The long note now stays let go. The replay format and re-judged results stay the same.
