---
'@be-music/skin-beatoraja': minor
---

Read and resolve beatoraja skins closer to beatoraja, checked against its source and the skins people use:

- Answer far more of beatoraja's ids, from shared tables: the score against the best record and the target, the points to the next rank, a chart's note kinds and densities, a folder's charts and lamps, the play options, the clock, the volumes, and each number as a rate for a `graph` or a `slider`. The level bars fill at level 10. An id a screen has no value for now hides its number instead of showing 0.
- Accept an id by beatoraja's property name, and `value`, `timer`, `draw` and `act` as Lua functions, or as a Lua script written as a text, wherever beatoraja takes them. A Lua function may also stand inside an `op` list.
- Take or drop the conditional parts of a JSON skin by the options picked wherever beatoraja reads them, `note`, `gauge`, `songlist` and `bga` included (`resolveBeatorajaSkinConditions`).
- Give Lua skins the `main_state`, `timer_util` and `event_util` of beatoraja, LuaJ's `require` steps with `package.path`, `load`, `loadfile` and `coroutine`, the keyboard and the pointer, and a view of the theme's files through `io`, `os`, `dofile` and `java.io.File`. A script still reaches nothing outside its theme, and one that never ends is stopped instead of hanging the page (`BeatorajaLuaInstructions`). A host can keep the files the skins write from one screen to the next (`LoadBeatorajaSkinOptions.writtenFiles`).
- Run Lua as LuaJ does where a skin can tell: `pairs` goes through the array of a table in order (a skin that added its elements that way was drawn back to front), a whole number prints without a fraction (`"img_" .. 10 / 2` is `img_5`), a sum past 32 bits no longer wraps around, a function that wants an integer truncates a fraction instead of failing, `table.sort` keeps LuaJ's order and takes any comparison function, `os.time` reads a date, and `math.pow`, `math.atan2` and `bit32` are back.
- Read every list and table a Lua skin returns: one with a gap, or with a name among its entries (`dst = { {...}, stretch = 1 }`), was dropped whole. A function's number may come in quotes, and a timer it starts before the scene is on.
- Read `hiterrorvisualizer`, `timingdistributiongraph`, `gaugegraph`, `bpmgraph`, `judgegraph`, sliders and graphs with the defaults, colours and cells beatoraja gives them.
- Offer beatoraja's own offsets on every play skin: "All offset(%)", "Notes offset", "Judge offset" and "Judge Detail offset".
- Convert a value of another type as beatoraja does, so a number in quotes (`r = "10"`) and a number given for a text work.
- Keep each entry of a `songlist` in its place, holes included, and export the rules of its bars (`resolveBeatorajaBarValue`, `resolveBeatorajaBarTextIndex`, `resolveBeatorajaBarLabels` and the rest).
- Bundle the videos a `source[]` names, as the files they are (`BeatorajaSourceMovie`), instead of reporting them as missing.
- Read beatoraja 0.9's custom numbers (`number[]`, `normalizeBeatorajaSkinCustomNumbers`) and its judge readouts for the keys and the scratch, and `include`, `clip_x` to `clip_h`, `offsetcenter`, a font's `type` and `fallback`, and a text's `overflow`.
- Show what the player has done: the judgments, score, clears, fails and last play of the best record, the totals over every play, and the internet ranking and the rival of a chart. The highest EX score (72) of a chart never played reads twice its notes instead of 0.
- Step the MODE filter in beatoraja's order (`BEATORAJA_KEYS_FILTER_CYCLE`), and tell the charts the library took in within the last 24 hours (`isBeatorajaBarNew`).
- Tell the layout of a number's digits from its cells alone, counted row by row. A `value` or `floatvalue` whose digits span several rows, or share a row with another frame, showed the wrong pictures.
- Keep a long note's hold timer on from its head to its end, and count the rhythm timer (140) from the last bar line, 1000 ms to a beat (`advanceBeatorajaRhythm`). They started again at the note's end and on every beat.
- Give a play no score until its first judgment. It started on 100 % and rank AAA.
- Count a judgment right on time, those of AUTO PLAY included, as early (410-419), and a missed note as late, the end of a charge note included.
- Light the ops of a course stage on the decide screen (290, 280-283 and 289) and name the course's stages there (texts 150-159).
- Read an average duration (372, 373) of 0 on a course's result, as beatoraja does. It read 1000 ms.
- Start the lane judgments of 48 KEYS' 2P side at 0. They read -1, as the lanes a mode lacks do.
- Give the gauge as many cells as meet the borders of the mode an option changed the play to (`resolveBeatorajaGaugeParts`).

`BeatorajaJudgeStateTracker` replaces `createBeatorajaJudgeStateGraph`, `resolveBeatorajaJudgeStateMove`, `resolveBeatorajaPlayJudgeGraph` and `resolveBeatorajaResultJudgeGraph`: it follows a play's judgments and gives both judge graphs (`judgegraph[].type` 1 and 2). The polyline helpers (`resolveBeatorajaScorePolyline`, `resolveBeatorajaGaugePolyline`, `resolveBeatorajaResultPolyline`) are gone, since beatoraja has no graph that draws one.
