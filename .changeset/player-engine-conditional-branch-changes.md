---
'@be-music/player-engine': patch
---

Fix what charts with KaleidBeat `#CONDITIONAL` blocks sound and are judged by after a block:

- A press that judged no note could play the keysound of a note, or invisible object, of a branch the play did not take. Every judge ruleset now passes over those notes, as plugout already did.
- The volume changes (`97` / `98`) stayed those of the `#DEFAULT` branch, and the shared ones kept their time when the branch taken changed the tempo. They now follow the branches taken, also after a seek and in PRACTICE.
- The `#EXRANKxx` changes (`A0`) did the same, so LR2 judged by the wrong windows. The replay now records the changes of the branches taken in `chart.judgeRank.timeline`, and chart verification compares them up to the first block that took a branch other than its default.
- `RATE` counted a CN or HCN as one judgment, so it could pass 100%. It is now the score rate the result shows.

In a two-player play both players follow the volume and `#EXRANKxx` changes of the 1P player's branches. Charts without `#CONDITIONAL` are unchanged.
