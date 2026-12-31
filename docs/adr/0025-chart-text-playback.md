[日本語](./0025-chart-text-playback.ja.md)

# 0025: Chart text follows engine time and judgment effects

## Context

The [TEXT command observations](https://hitkey.nekokan.dyndns.info/cmds.htm#TEXTXX) describe pomu's channel `99` selection, empty or undefined selections clearing text, and nanasigroove's `TEXT00` miss text. They do not establish a complete miss-display lifetime or a rule for every interaction with chart playback. Merely preserving the definitions leaves text invisible; treating `99` as a sound channel can also play an unrelated WAV slot.

## Decision

Resolve ordinary selections through chart-model's `buildChartTextTimeline` and `pickChartText`. The engine publishes the selected plain string as optional `PlayerUIFramePayload.chartText`. Missing or empty frame values clear the host display. Text has no effect on judgments, score, replay inputs or sound triggers.

Use these Be-Music presentation rules where native behavior is unspecified:

- Before the first channel-99 selection, ordinary text is empty. `TEXT00` is only a miss override, never initial text.
- The judge effect that shows the [POOR image](../player-judgment.md#poor-image) also drives the miss override. It lasts 0.5 chart seconds from the latest one, with an exclusive end; a hit does not end it, as it does not end the image. Absent `TEXT00` leaves ordinary text intact; explicitly empty `TEXT00` temporarily hides it.
- Channel `99` continues updating the underlying selection during a miss. Expiry restores the selection at the current chart time.
- Pause holds both selection and miss lifetime. Manual seek discards live miss history; AUTO and replay seek reconstruct it from silent judge effects. A fresh play owns fresh state.
- Negative-BPM reversal freezes selection and miss state at its reversal time and ignores later judgment inputs.
- Without a practice-range override, the final executable text cue keeps the chart open until at least one chart second after its selection, including a final clear. This lets hosts present cues after the last note.

Browser native, Canvas, LR2 and beatoraja views show the text as a caption inside the skin's BGA frame, along its lower edge. Neither the chart formats nor the LR2 and beatoraja skin formats name a place for it. Skins set the BGA frame aside for the chart's own presentation, so a caption there keeps off the lanes, judgment, combo, score and title. A beatoraja skin that reads text 20100 or 20103 places the text itself, and Be-Music then draws no caption ([beatoraja skins](../beatoraja-skin.md)).

- The caption is centred, wraps at the frame's width and grows upward from a fixed lower edge. It keeps to the lower half of the frame by shrinking its text to 80% at most; a longer text or a smaller frame uses the whole height. The gap under it clears the label a built-in monitor shows without a BGA.
- Of several BGA frames, one the lanes do not cross comes first, then the largest, then the first authored. Where the lanes cross the only frame, such as a full-screen BGA, the caption takes its widest part beside them.
- On LR2 and beatoraja skins the caption keeps clear of the texts, numbers and graphs the skin draws over its BGA. It stands above one that crosses the lower edge, and narrows for one at the side. The view reads them when a text appears, so a moving readout does not move the caption.
- Without a frame, as in the landscape touch layout or on a skin that hides its BGA, the caption stands on the judgement line in the widest space beside the lanes. If the lanes fill the stage, it goes over their top.

The frame is where the skin shows a BGA, so the caption stays there when the chart has none. One pure layout (`view/shared/chart-text-layout.ts`) gives the Canvas and DOM views the same lines at the same place. The overlay is pointer-transparent and shows literal text rather than HTML. The terminal uses a reserved, width-clipped `TEXT` row; line breaks and terminal controls cannot alter its screen layout. These placements are Be-Music UI policy, not native-player layout parity.

## Consequences

Text state uses the same chart clock and judgment history across hosts. No timer or replay schema extension is needed. Original definitions, quotes and unknown directives remain unchanged when writing source charts. pomu's obsolete `#SONGxx` defines an index `#TEXTxx` leaves undefined and is written back as written (#847). NONSTOP retains every stage’s source timeline and miss definition in `NonstopStitchMap.chartText`; hosts pass it as `PlayerOptions.chartTextStages`. Browser hosts wire it automatically, and Node gameplay-worker play options carry it across the worker boundary. The exclusive stage window selects its own text program, including a selection before a trimmed start. Empty stages clear the preceding text. Miss inputs belong to the stage at the actual judgment time and cannot cross a boundary. FIT maps the course clock back to the source clock, so the miss lifetime is 0.5 source-chart seconds; source reversal freezes that stage only until its window ends. AUTO/replay seek reconstructs the appropriate stage’s history. These are Be-Music composition rules. The plain program is structured-cloneable and replay restitching rebuilds it, but a flattened chart alone does not serialize per-stage text behavior.
