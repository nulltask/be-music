---
'@be-music/player-engine': patch
---

Record the replay of a BMD play without the judged FREE ZONEs (`SF` to `SI`) of the `#CONDITIONAL` branches it did not take. Such a zone could stay in the replay, after a branch that changes the tempo or where a press ahead of the block had taken a tap at the zone's start. The replay then gave one more POOR when it was judged again, and the chart verification refused it. A zone is drawn as one note and judged as another, and the recorder read the state of the one that does not keep it. It now gets the two together.
