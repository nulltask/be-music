---
'@be-music/player-scene-model': minor
---

Add beatoraja's rival score targets (`RIVAL_RANK_1` to `3`, `RIVAL_NEXT_1` to `3`) to `SCORE_TARGET_IDS` and `resolveRivalTargetEXScore`, which picks the score among the rivals' bests and the player's own as `RivalTargetProperty` does. `RankingScoreTarget` gains `board` (`'ranking'` or `'rivals'`) to say which list a target reads.
