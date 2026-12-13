---
'@be-music/player-scene-model': minor
---

Add beatoraja's rival score targets (`RIVAL_RANK_1` to `3`, `RIVAL_NEXT_1` to `3`, `RIVAL_1` to `3`) to `SCORE_TARGET_IDS`, with `resolveRivalTargetEXScore`, which picks the score among the rivals' bests and the player's own as `RivalTargetProperty` does, and `resolveRivalIndexTargetEXScore`, which reads the n-th rival of the player's own order for `RIVAL_<n>`. `RankingScoreTarget` gains `board` (`'ranking'` or `'rivals'`) to say which list a target reads, and the kind `'INDEX'` for `RIVAL_<n>`.
