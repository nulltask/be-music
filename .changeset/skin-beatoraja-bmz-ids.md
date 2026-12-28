---
'@be-music/skin-beatoraja': minor
---

Know the ids bmz-player adds to beatoraja's for the decide, play and result screens, so a skin written for it finds them by number and by name: the chart's text, the judgments of the scratch and the keys apart, the next BPM change, the grades around the score, the key mode, the hi-speed mode, the long-note policy, START and SELECT, and a course's stages. The main entry exports `BMZ_OP`, `BMZ_NUM`, `BMZ_TEXT`, `BMZ_TIMER`, `isBMZIndexId` and `isBMZNumberId`.

Add the resolvers behind them to `/scene`: `resolveBMZNumber`, `resolveBMZIndex`, `resolveBMZText` and `resolveBMZOps` over `BMZFacts`, `planBMZBPMChanges` and `findBMZBPMChanges` for the BPM changes, and `resolveBMZSplitJudge` for the judge areas. No id of beatoraja's changes its meaning.

Read bmz-player's conditions joined with `&&` in a `draw` and an `op`, such as `"number(19062) >= 10 && number(19062) < 100"`, in Lua skins too. They failed as Lua, so its bundled antique skin drew every form of its BPM change over the others.
