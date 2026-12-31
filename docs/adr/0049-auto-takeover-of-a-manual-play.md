[日本語版](./0049-auto-takeover-of-a-manual-play.ja.md)

# AUTO takes the lanes of a manual play in place

## Context

The embed's AUTO checkbox changes who plays during a play. The engine ran a play as AUTO or as manual from start to end ([ADR 0003](./0003-one-play-loop.md)), so the browser made the scene again in the other mode and sought to the second the play had reached ([ADR 0016](./0016-seek-play-loop-command.md)). That showed: the seek bar read 0 for a moment, the audio stopped and started, the score and the gauge went back to the start, and turning AUTO off made the play a practice seek.

## Decision

Who has the lanes is a command to the running play, handled by the play loop between two ticks. Nothing is started again and nothing seeks.

- **Command.** `PlayerInputCommand { kind: 'auto-play', enabled }`. The controls keep the last one of a drain and the loop applies it at its next tick; during the lead-in it sets who starts the chart. A seek waiting for the same tick applies after it, so a chart AUTO starts partway counts the notes before the target.
- **A manual play that lends its lanes.** Only the manual strategy takes the command (`PlayJudge.setAutoPlay`). The session stays a manual one: its input runtime, its audio session and its background audio are those of a manual play. A replay, an AUTO play (`autoPlay`) and a two-player play ignore the command.
- **Hand-over.** The judge that has the lanes hands the next one the chart second, the combo and the long notes in flight (`LaneHandover`). The score, the gauge and the `judged` marks on the notes are shared, so they go on. AUTO plays the notes still unjudged, the ones just past at once, and finishes the long notes the player held; a manual core made for the hand-back counts only the notes still unjudged and lets AUTO's long notes end by themselves, as AUTO SCRATCH's do. A judged FREE ZONE in progress goes on in the same way: the notes the player and AUTO hit in it count together, and one AUTO was in is not missed. Under plugout a press with nothing to judge sounds the last note on its lane, whoever played it. The keys the player held are forgotten, and the gauge ticks of a Hell Charge note end when AUTO takes its lane. `AFTER_AUTO` (`judge-core-handback.ts`) says for each field of the judge core whether the new core's own value is right or it comes from the hand-over, and a field added to the core does not compile until it is listed there.
- **No replay.** The recorder is discarded the first time the lanes change hands: the recorded inputs no longer say what was played.
- **Browser.** `PlaySceneOptions.autoPlaySwitch` makes such a play and `PlayScene.setAutoPlay` sends the command. The play is practice from its start, and it can seek while either side has the lanes.

```mermaid
sequenceDiagram
  participant S as Play session
  participant E as Play loop
  participant M as Manual judge
  participant A as AUTO judge
  S->>E: input auto-play(on)
  E->>M: setAutoPlay(on, now)
  M->>A: hand-over (second, combo, notes in progress)
  loop every tick
    E->>M: judge(tick)
    M->>A: judge(tick)
  end
  S->>E: input auto-play(off)
  E->>M: setAutoPlay(off, now)
  A-->>M: hand-over (second, combo, notes in progress)
```

## Trade-offs

The switch costs no teardown and is not heard, and the score of both sides adds up in one result. The price is a second way to start a judge: partway, from marks another judge left. A note the player had not hit when AUTO takes the lanes is judged PGREAT even when it is a little late, and a note whose keysound AUTO queued ahead of the hand-back can sound twice when the player then hits it.

An AUTO play started this way is a manual session, so it differs from `autoPlay` where the session set-up depends on the mode: the end of a chart with an LR2 negative-BPM reversal, and the judge-window readout. LR2 and beatoraja skins set their AUTOPLAY option once per play and do not follow a switch; the built-in views read it from every frame.

Making the manual judge core auto-play every lane (AUTO SCRATCH on all lanes) was the alternative. It needs no second judge, but it sounds each note at its judgment instead of ahead at the audio write head, which AUTO play does for sample-accurate timing.
