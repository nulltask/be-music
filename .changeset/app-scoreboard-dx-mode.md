---
'@be-music/app-scoreboard': minor
---

Name the ruleset that follows That-Which-Must-Not-Be-Named DX Mode. The API and links name it `dx` and no longer take its earlier id. A migration renames it in the stored scores, results, bests, gauges and lane options; no figure or rank changes. The migration can run again after the deploy, to take in plays stored under the earlier id in between. Replays uploaded under the earlier id stay stored, but no longer open in Play.
