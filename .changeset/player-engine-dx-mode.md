---
'@be-music/player-engine': minor
---

Rename the ruleset that follows That-Which-Must-Not-Be-Named to DX Mode. Its id is `dx`, its revision `dx/0` and its option values `dx:BATTLE`. Exports that carried the earlier id carry `DX` instead: `resolveDXGauge`, `resolveDXGaugeUnit`, `resolveDXRankIndexFromScore`, `resolveDXRankLabel`, `resolveNextDXRank`, `DX_RANK_LABELS` and `DXRankLabel`. The windows, gauges and judging rules do not change.

Replays and course replays that name the earlier id, as their ruleset or as the source of their gauge or BATTLE, are rejected as ones of an unknown ruleset.
