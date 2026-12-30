---
'@be-music/player-engine': patch
---

Record the beat of a mine that a mine option added (`ReplayNote.beat`) when a very fast tempo puts several rows of the chart in its microsecond. The replay did not tell which row the mine was on, so with EXTRA NOTE, which fills the cells the mines leave open, the replay could fail to open.
