[日本語版はこちら](./README.ja.md)

# Regression Corpus

`corpus.test.ts` pushes every chart in [`test/fixtures`](../fixtures/README.md) through the whole toolchain and pins what each stage produces in `__expected__/<chart>.json`. Unit tests assert what a function should do; this suite records what the toolchain currently does on real chart files, so a refactor that moves logic between packages fails here as soon as any stage's output shifts.

## What each expected file records

- `parse`: metadata, resources, measures, BMS / bmson extensions, the control-flow directives, and every event (`measure:channel@num/den=value`).
- `stringify`: the chart written back to its own format (one array entry per line), plus `roundTripPlayableNotesEqual`, which is whether re-parsing that output gives back the same playable notes.
- `variants`: one entry per `#RANDOM` draw (`random-low` / `random-high` for charts with control flow, `default` otherwise). Each entry holds:
  - the drawn patterns, play variant, and reference BPM
  - tempo and STOP points
  - every sample trigger
  - the replay chart facts
  - the note list the engine prepares for play
  - the simulator's results under every judge ruleset for three fixed input streams: `missed` (no input), `perfect` (every note on time), and `offset` (presses cycled across every judge window, with every 7th note skipped)
  - next to them, under `engine`, the live engine's summary (plus its max combo) from replaying the same stream through `manualPlay` under the same rulesets

Times are integer microseconds and beats are rounded to 1e-6, so floating-point noise never shows up as a diff.

## Running and updating

```bash
pnpm test:regression
```

```bash
pnpm test:regression -u
```

A diff in an expected file is not automatically a bug. When the change is intended, regenerate with `-u` and review the diff in the pull request like code. Adding a chart to `test/fixtures` adds an expected file automatically.

## Engine replays

The engine first runs once per variant with no input, to capture the note list it prepares; the input streams are built from it. Each stream is then replayed through `manualPlay` at 64x speed under every judge ruleset. A replay steps the deterministic judge core from one judgment instant to the next (`advanceJudgeCoreReplay`): each recorded input's microsecond and the microsecond after each timed judgment. Its outcome does not depend on tick timing or speed and can be pinned like any other stage. `engine-determinism.test.ts` replays every stream again at 1024x and requires the same summaries and the same re-recorded input streams; repeat runs at 64x are covered by the corpus itself, since every run is compared against the same files. Charts run concurrently because replays mostly wait on their tick loop.

The engine results are pinned next to the simulator results for the same stream, and the suite fails when the engine's own result in the replay (`results.native`) differs from the simulator's result in any field: judgment counts, fast / slow, EX-SCORE, judgment count, max combo, DJ LEVEL, score, and the exact final gauge. It also fails when the play ends on another combo than the judgment timeline of its replay. `packages/player-engine/src/replay/equivalence.test.ts` reduces each rule to a minimal case; this suite catches the combinations real charts reach.

## Golden replays

`golden-replays/` holds judging to the versions it is stored under ([Versioning and migration](../../docs/versioning.md)). `replays/` has five plays and one NONSTOP course in both placements, with inputs on each side of the edges of the key and long-note end windows at `#RANK 2`. `__expected__/<ruleset>-<revision>.json` has what a ruleset makes of them, the versions it did so under, and its windows and gauges. The corpus fails on many such changes too, but it names no version and misses a window that moves by a millisecond.

When the test fails and the change is intended, its message says what to do. While the version is `0`, record the expected files again and review the difference:

```bash
pnpm test:regression golden-replays -u
```

Once it is stable, raise the version. That writes a new expected file next to the old one, which `-u` never overwrites.

The replays are recorded from `golden-replays/plays.ts`. Record them again only while every version in them is `0`, after changing a play, the replay format or the stitching:

```bash
BE_MUSIC_RECORD_GOLDEN_REPLAYS=1 pnpm test:regression golden-replays -u
```

## Differential fuzzing

`engine-simulator-fuzz.test.ts` holds the engine and the simulator to the same agreement on seeded random charts in every play mode (7 / 14 keys, 5 keys, PMS, 24-key keyboard): taps, long notes in each `#LNMODE`, mines, BPM and `#EXRANK` changes, and input streams that press across and past every window, release long notes early and late, re-press, and hold keys across mines. Each case is replayed under every judge ruleset with a drawn gauge and AUTO SCRATCH setting, and any field that differs fails the test with its seed. It runs 40 seeds per mode; rare corners need more, so raise the count locally when touching the judges:

```bash
BE_MUSIC_FUZZ_SEEDS=1000 pnpm exec vp test run test/regression/engine-simulator-fuzz.test.ts
```

A failing seed reproduces exactly; reduce it to a minimal case in `equivalence.test.ts` alongside the fix.

## Compatibility test suite

Run `pnpm run test:compatibility` from the workspace root. The command writes the reference matrix to `tmp/compatibility/matrix.md` and event differences to `tmp/compatibility/report.json`. CI uploads both as the `compatibility` artifact. The regular regression project runs the same assertions.

The [measurement notes](../../docs/research/chart-semantics.md) describe the captures. CI reuses them offline. For Kaleid Beat 1.0.4, compare 32 AUTO recordings with scheduled tones. The 48 kHz onset detector allows less than 1 ms of drift. Frequency, count and order must match exactly. Sort tones at an identical onset by frequency. For beatoraja, compare REMOVE and ADD on two charts at six bar lines each. Compare time and STOP in integer microseconds, beat, BPM, speed and the assist flag exactly.

Only `match` and `resolved` pass. The suite rejects `known`, `changed` and `regression`. Separate tests require exact agreement with the previous default schedules for all 25 original charts.

The versioned Be-Music trace records source positions, replay timing, inputs, condition values, decisions, visual cues and engine callbacks in order within each stream. Repeat the same seeded play under each ruleset with coarser timers and audio clocks. An 8 ms clock rounds 60 ms releases down to 56 ms. The test checks that change explicitly. These checks cover simulated frame cadence and display commands. Full native rendering, manual judgments and physical latency remain unverified.

To read a whole folder of charts beside beatoraja's own parser, see [Comparing charts with beatoraja](../../scripts/compatibility/README.md). It needs beatoraja's JAR files, so CI does not run it.
