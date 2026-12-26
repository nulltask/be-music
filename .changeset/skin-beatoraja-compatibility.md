---
'@be-music/skin-beatoraja': minor
---

Read and resolve beatoraja skins closer to beatoraja, checked against its source and the skins people use:

- Answer far more of beatoraja's ids, from shared tables: the score against the best record and the target, the points to the next rank, a chart's note kinds and densities, a folder's charts and lamps, the play options, the clock, the volumes, and each number as a rate for a `graph` or a `slider`. An id a screen has no value for now hides its number instead of showing 0.
- Accept an id by beatoraja's property name, and `value`, `timer`, `draw` and `act` as Lua functions wherever beatoraja takes them.
- Take or drop the conditional parts of a JSON skin by the options picked wherever beatoraja reads them, `note`, `gauge`, `songlist` and `bga` included (`resolveBeatorajaSkinConditions`).
- Give Lua skins the `main_state`, `timer_util` and `event_util` of beatoraja, LuaJ's `require` steps with `package.path`, and a view of the theme's files through `io`, `os`, `dofile` and `java.io.File`. A script still reaches nothing outside its theme.
- Run Lua as LuaJ does where a skin can tell: `pairs` goes through the array of a table in order (a skin that added its elements that way was drawn back to front), a whole number prints without a fraction (`"img_" .. 10 / 2` is `img_5`), a sum past 32 bits no longer wraps around, a function that wants an integer truncates a fraction instead of failing, and `math.pow`, `math.atan2` and `bit32` are back.
- Read `hiterrorvisualizer`, `timingdistributiongraph`, `gaugegraph`, `bpmgraph`, `judgegraph`, sliders and graphs with the defaults, colours and cells beatoraja gives them.
- Offer beatoraja's own offsets on every play skin: "All offset(%)", "Notes offset", "Judge offset" and "Judge Detail offset".
- Convert a value of another type as beatoraja does, so a number in quotes (`r = "10"`) and a number given for a text work.
- Keep each entry of a `songlist` in its place, holes included, and export the rules of its bars (`resolveBeatorajaBarValue`, `resolveBeatorajaBarTextIndex`, `resolveBeatorajaBarLabels` and the rest).
- Bundle the videos a `source[]` names (`BeatorajaSourceAsset.movie`) instead of reporting them as missing.

`BeatorajaJudgeStateTracker` replaces `createBeatorajaJudgeStateGraph`, `resolveBeatorajaJudgeStateMove`, `resolveBeatorajaPlayJudgeGraph` and `resolveBeatorajaResultJudgeGraph`: it follows a play's judgments and gives both judge graphs (`judgegraph[].type` 1 and 2). The polyline helpers (`resolveBeatorajaScorePolyline`, `resolveBeatorajaGaugePolyline`, `resolveBeatorajaResultPolyline`) are gone, since beatoraja has no graph that draws one.
