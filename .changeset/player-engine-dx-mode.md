---
'@be-music/player-engine': minor
---

Rename the ruleset `____` to DX Mode. Its id is `dx`, its revision `dx/0` and its option values `dx:BATTLE`; `resolve____Gauge` and `resolve____GaugeUnit` are now `resolveDXGauge` and `resolveDXGaugeUnit`. Its windows, gauges and judging rules do not change.

Replays and course replays that name the earlier id read as `dx` and are written with it. Add `renameLegacyRuleset`, which does the same to an id, an option value or a revision a host has stored.
