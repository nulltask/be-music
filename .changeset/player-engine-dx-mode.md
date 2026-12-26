---
'@be-music/player-engine': minor
---

Rename the ruleset that follows That-Which-Must-Not-Be-Named to DX Mode. Its id is `dx`, its revision `dx/0` and its option values `dx:BATTLE`. Exports that carried the earlier id carry `DX` instead: `resolveDXGauge`, `resolveDXGaugeUnit`, `resolveDXRankIndexFromScore`, `resolveDXRankLabel`, `resolveNextDXRank`, `DX_RANK_LABELS` and `DXRankLabel`. The windows, gauges and judging rules do not change.

Replays and course replays that name the earlier id read as `dx` and are written with it. Add `renameLegacyRuleset`, which does the same to an id, an option value or a revision a host has stored, and `LEGACY_DX_RULESET_ID`, the earlier id itself.
