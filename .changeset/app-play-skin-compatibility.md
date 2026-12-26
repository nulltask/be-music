---
'@be-music/app-play': minor
---

LR2 and beatoraja skins on the decide, play and result screens now receive the best record, the other charts of the folder, the play options, the target and the player's name, so they no longer show 0 or blanks there, and the select screen shows the player's name. An LR2 result skin written for beatoraja draws its graphs of the notes and judgments. Course stages use the skin LR2 would read for that stage on every screen, and the decide screen of a course replay is marked as one.

A beatoraja select skin in Lua is loaded again on every return to the select screen, as beatoraja does, so the parts its own timers drive stay after a play. What it writes to a file stays too.

The decide screen of a course names the course and its stages, and its result adds up the early and late judgments of every stage.

Pick the options, files and offsets an LR2 skin declares in the skin options, which only listed a beatoraja skin's before, and a beatoraja skin's custom numbers in a new Numbers tab. The picks are kept per skin file.

While you are signed in, LR2 and beatoraja skins show the Scoreboard's ranking and your rival where they would show their own internet ranking. As on the built-in select screen, the summaries of the charts around the cursor are read for it.

The best records now keep the judgments and the score of the best play, how often a chart was cleared and failed, when it was last played and with which options, and the player's totals over every play are kept beside them. Both stay in the browser. Records from before have no judgments until a better EX score is set.

A replay slot can follow LR2's save rules, **Clear (LR2)** and **Full combo (LR2)**, and a skin's own sliders and buttons change the volumes, the lane keys and the save rules.

A theme that only has a beatoraja result skin now shows it after a play on another skin, and a beatoraja theme without a result skin shows the built-in result instead of going straight back to song select.
