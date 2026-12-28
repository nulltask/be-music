[Japanese version](./0040-replay-input-sources.ja.md)

# 0040: Key scratch holds by a recorded input source

Status: accepted. Date: 2026-11-06. Supersedes the judging part of [ADR 0037](./0037-scratch-spin-input.md).

## Context

beatoraja remembers the physical key that started a scratch long note (`sckey` in `JudgeManager`, [`83574048`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/play/JudgeManager.java#L351-L370)) and keys three rules by it: a press from another key ends a back-spin scratch (BSS) and judges its tail; a release of the starting key ends a BSS only when it would judge POOR ([L494-L511](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/play/JudgeManager.java#L494-L511)); and a scratch LN is let go only by the starting key ([L522-L531](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/play/JudgeManager.java#L522-L531)). ADR 0037 judged a BSS on a recorded spin (`'cw'` / `'ccw'`), which reproduces the first rule for a two-key scratch but not the other two, and it cannot tell two keys that spin the same way apart.

The owner decided (issue #605) that turntable directions, keyboard keys and controller buttons share one input-source model, meant for dedicated controllers such as PHENIXWAN, that a replay records no device-identifying data, and that the replay format needs no backward compatibility (it is still at revision 0).

The judge core, a replay and the replay simulator must reach the same judgments from the same recorded input, so the source has to be part of the input. Options considered:

1. **Keep the spin and add the release rules on top.** A spin is a direction, not an identity: two keyboard keys of one scratch lane that spin the same way could not be told apart, and the scratch LN rule needs the key itself.
2. **Record the raw key tokens and make them authoritative.** Tokens are host-specific spellings (`'ctrl-left'` and `'control-left'` are one key), a touch lane reuses its keyboard key's token, and a controller has no tokens.
3. **A source table per replay, referenced from every input.** `play.inputSources` lists each physical input once (`kind`, coarse `device`, normalised `label`, and a turntable's `direction`), and every input event names one by `source`.

## Decision

Model 3. Every `ReplayInputEvent` carries a required `source` integer into `play.inputSources`; `tokens` is dropped, and `spin` stays for display only. `parseReplay` checks unique ids, references that resolve and a `direction` on exactly the turntable sources, and rejects a log without sources rather than guessing one. `play.analogScratch` optionally names the algorithm a host used to turn an analog axis into presses; the log keeps the resulting events, never axis samples.

Each physical key bound to a lane is its own source (`keyboardInputSource`, named by its first token); each lane's touch zone is one; a controller passes its sources on the input commands. The web host reads standard-mapped Gamepads through this boundary using the CS DualShock assignment: D-pad to key 1, L1 / Square / R1 / Cross / Triangle / Circle to keys 2–7, and L2 / R2 as the two turntable directions. It records generic button and turntable labels only.

The judge core and the simulator remember the head's source on a scratch hold. A press from another source ends a BSS under every ruleset that plays one (beatoraja's CN / HCN and every That-Which-Must-Not-Be-Named long note). Under beatoraja only (`RulesetConfig.scratchHoldsBySource`), a release of the head's source that would judge POOR ends a BSS there, and a scratch LN is let go only by its head's source. LR2 is unchanged. ([ADR 0063](./0063-long-note-kinds.md) later made this follow the note's kind: a CN or an HCN on a scratch lane is a BSS under every ruleset, LR2 included.)

**Single-source lanes play a lenient rule.** Strict rules would make every BSS unclearable on a lane with one source. Whether a source has a counterpart is a property of the source (`hasScratchCounterpart`): a turntable direction always has the other direction, and every keyboard scratch lane has at least two keys, so both play strict; a touch zone, a controller button and an unknown source play lenient, where any fresh press on the lane ends the BSS and a release settles nothing. Deciding it from the source rather than from the bindings keeps it knowable from the replay alone, so a live play and its re-simulation always agree.

## Consequences

Replays recorded before this change no longer parse, and the Scoreboard refuses them with `invalid-replay`; replays already stored there can no longer be re-read (the played-file backfill gives them no length). Scores change where beatoraja's rules now apply: a BSS let go far before its tail is a POOR, and a scratch LN survives another key's release. Lane holds and ANY KEY routes are keyed by source, so the live engine and its replays key them the same way. A controller host only has to name its sources; a lane bound to a single controller button plays the lenient rule, which a future binding table could make strict. A coarse `device` class can later split keyboard and controller rankings without collecting more data.

## Amendment: the lenient rule is a Be-Music input policy (#1181)

The single-source rule above is not a reference behavior and is not presented as one. beatoraja ends a BSS on another key's press and has a separate POOR path for the release [V] ([press](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/play/JudgeManager.java#L351-L370), [release](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/play/JudgeManager.java#L494-L511)); it defines nothing for a lane that only one source can press.

- **Classification.** It is a capability adaptation: a policy for an input device that cannot perform the strict rule, chosen by the source's kind and device. It is not an assist option, sets no assist flag, and does not lower a lamp. It relaxes judging all the same, which is the trade-off this ADR accepted.
- **What a replay holds.** Each input names its source, and `play.inputSources` records each source's kind and device. The rule is decided from those alone, so every ruleset that plays a BSS re-judges the same inputs to the same result, under any target ruleset. No separate policy field is needed while the rule is a function of the recorded source.
- **Known limit.** Whether a source has a counterpart is inferred from its kind, not read from the bindings: a controller button is always treated as single-source, even when the player bound two buttons to the lane. Recording the actual counterpart capability would need a new replay field and a replay version change, and is not done here.
- **Records.** A play that used the lenient rule is saved and ranked as any other. Whether a ranking separates input devices is a Scoreboard decision; the recorded `device` class is what it would use.

## Amendment: device names on the player's opt-in (2026-11-17)

The owner decided that a player may choose to record their controllers' own names in a replay, off by default. The decision above that a replay records no device-identifying data stays the default; this amends it only for a player who opts in.

- **What is recorded.** An input source may carry `deviceName`: the name the host reported for the device, in the web player a pad's `Gamepad.id`, which often names its vendor and product ids. Keyboards and touch report none. The recorder keeps it only under `ReplayRecordingOptions.includeDeviceNames` (the web player's "Record device names in replays"), removes control characters, trims it and cuts it to 128 characters. No serial is recorded.
- **Why opt-in.** Judging needs only whether two inputs share a source, never which device they came from. A device name is diagnostic: it can tell which controller a play used. It can also identify the player's hardware, and a replay leaves the player's hands (saved files, replay slots, Scoreboard submissions), so only the player turns it on.
- **Judging is unchanged.** `deviceName` is not part of `inputSourceKey`, and no judge rule reads it. A play records the same `inputs` with or without it, and every ruleset re-judges a replay to the same result whether the name is present or not. A source keeps the name it was first registered with, so swapping a controller in the same slot mid-play does not split one source in two.
- **Format.** It is an optional field, so the replay stays at revision 0; `parseReplay` validates it when present.

## Amendment: a scratch lane comes up with its last source (2026-12-27)

The decision above left LR2 unchanged: the release of any key of the lane let a scratch LN go. That was not LR2's rule. LR2 reads the two directions of a turntable as one button, which comes up only once neither is held, so turning the turntable back does not end the note.

- **The rule.** Under every ruleset but beatoraja, which keys a scratch LN by its head's source, a release leaves a scratch lane down while another source holds it. The judge core and the simulator share the rule (`keepsScratchLaneDown`). DX Mode and plugout4 document none of their own, so `dx` and `plugout` take LR2's. A key lane still lets go on the release of any key bound to it.
- **Replays.** The recorded inputs do not change, but a stored replay with such a release can be judged differently. The rulesets stay at development revision `/0`; [Replays](../replay.md) lists the change under "Versioning".
