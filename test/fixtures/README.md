# Test Chart Fixtures

[日本語版はこちら](./README.ja.md)

Shared chart and audio fixtures for the Be-Music test suite. Every chart here targets one coherent feature cluster, and
every chart is read by at least one test — a fixture no test reads goes stale without anyone noticing, which is how the
problems fixed in this directory got in.

The corpus-level guard lives in [`packages/chart-parser/src/fixtures.test.ts`](../../packages/chart-parser/src/fixtures.test.ts). It
scans this directory, parses every chart off disk, and requires each one to yield playable events after control-flow
resolution. Add a chart here and it is picked up automatically; break one and that test fails.

## Conventions

- Name a chart after the feature it exercises, in kebab-case.
- Pick the extension deliberately. `.bms` / `.bme` / `.bml` / `.pms` feed lane-mode detection, and `.bmd` selects
  KaleidBeat's dialect, so the extension is part of what a fixture asserts.
- Open with the `*---------------------- ... FIELD` section banners the existing charts use, and explain in a `*`
  comment block what the chart is for and which behaviour would break if it changed.
- Reference only audio files that already exist in this directory, so every chart is actually playable by hand.
- Give a chart with many files of its own a folder, named after the chart, and a test of its own: the corpus scan reads
  only this directory.

## Charts by feature

### Header and directive coverage

| File                                   | Covers                                                                                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `four-measure-command-combo-test.bms`  | Every extension header and object channel the parser routes, one 4-measure block per command group. Proves routing and roundtrip preservation, not payload validity. |
| `extended-directives.bms`              | The same directive family with payloads the `@be-music/chart-model` value parsers accept: `#EXWAV` `pvf`, `#EXBMP` ARGB tuple, `#ARGB` hex and decimal, `#BGA` sub-region, `#SWBGA` animation, `#WAVCMD` pitch/volume/loop, `#EXRANK` on channel `A0`, `#CHANGEOPTION` on channel `A6`, `#STP`. |
| `base62-ids.bms`                       | `#BASE 62` — upper, lower and mixed case object IDs as distinct slots, in indexed headers, channel streams, `#LNOBJ`, and inside a `#RANDOM` / `#IF` block.          |
| `sjis-encoding-test.bms`               | Shift_JIS auto-detection. Its parsed IR is pinned in `sjis-encoding-test.json`.                                                                                     |

### Timing and drawing gimmicks

| File                        | Covers                                                                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scroll-speed-gimmick.bms`  | One measure per gimmick: `#xxx02` measure length, `#xxx03` hex BPM, `#xxx08` `#BPMxx` reference, `#xxx09` STOP, `#xxxSC` `#SCROLLxx` (including `0` and negative), `#xxxSP` `#SPEEDxx`, then all of them in one measure. |
| `measure-length.bms`        | A single shortened measure surrounded by normal ones.                                                                                                          |
| `bus-volume-channels.bms`   | Channels `97` (BGM bus) and `98` (key bus) dynamic volume, including both buses moving on the same beat.                                                       |
| `nonpositive-bpm.bms`       | Channel `08` pointed at a zero slot, a negative slot, and an undefined slot — the tempo points the timeline has to drop while still leaving a playable chart.   |
| `negative-bpm-reverse.bms` | A negative `#BPMxx` through channel `08`: LR2 scrolls the chart backwards from there, and nothing after it sounds. |
| `negative-bpm-undefined-slot.bms` | Channel `08` pointed at an undefined `#BPMxx`, which LR2 reads as a BPM of -1. |
| `negative-bpm-zero.bms` | A `#BPMxx` of 0 through channel `08`: the scroll stops in LR2 and no later event fires. |

### Long notes

| File                              | Covers                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------- |
| `ln-mode-1-long-note.bms`         | `#LNMODE 1` (LN) with `#LNOBJ` head/tail pairs. Also the 7 KEY SP lane fixture.  |
| `ln-mode-2-charge-note.bms`       | `#LNMODE 2` (CN) — same chart data, different mode.                              |
| `ln-mode-3-hell-charge-note.bms`  | `#LNMODE 3` (HCN) — same chart data, different mode.                             |
| `lntype2-long-note.bms`           | `#LNTYPE 2` continuous runs: one run in a measure, two runs split by a gap, and a run crossing a measure boundary. |
| `ln-9key-popn.bms`                | Long notes on all nine POPN lanes with `#PLAYER 3`.                              |

### Lane modes

One fixture per branch of `resolveChartPlayVariant`.

| File                          | Lane mode   |
| ----------------------------- | ----------- |
| `5key-sp.bms`                 | 5 KEY SP    |
| `ln-mode-1-long-note.bms`     | 7 KEY SP    |
| `9key-all-keys-quarter.pms`   | 9 KEY (PMS-STD) |
| `ln-9key-popn.bms`            | 9 KEY (`#PLAYER 3` + channel `17`) |
| `10key-dp.bms`                | 10 KEY DP   |
| `lane-order-test.bms`         | 14 KEY DP — also the lane-ordering chart, every classic column on both sides |
| `24key-keyboard-sp.bme`       | 24 KEY SP — extended `1A..1O` columns |
| `48key-keyboard-dp.bme`       | 48 KEY DP — extended columns on both sides |
| `7key-longnote.bml`           | 7 KEY SP — the `.bml` extension, which carries no parsing rule of its own but is on every chart-file allow-list |

### Lanes and hazards

| File                    | Covers                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| `invisible-notes.bms`   | Invisible keysound channels `3x` / `4x` — they sound but are neither drawn nor judged, and the 2P-side `4x` channels must not turn a single-player chart into a DP chart. |

### Control flow

| File                             | Covers                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `control-flow-random-demo.bms`   | `#RANDOM` / `#IF` / `#ELSE` with a metadata override, plus two `#SWITCH` / `#CASE` / `#DEF` blocks. Every object lives inside a branch, so the chart is empty until control flow is resolved. |

### bmson

| File                                | Covers                                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- |
| `bmson-strict-features.bmson`       | The full `info` block, `bga` headers and events, `lines`, and `notes[].l` / `.c`.                  |
| `bmson-lines-resolution-test.bmson` | Non-uniform `lines` and the resolution-dependent conversion of `stop_events.duration`.             |
| `bmson-mine-key-channels.bmson`     | beatoraja extensions: `mine_channels` mines (`Dx` / `Ex`, with `damage`) and `key_channels` hidden notes (`3x` / `4x`) routed through the `mode_hint` lane map, `info.ln_type`, and `notes[].t`. |

### Format round trips

These five files only mean anything as a set, and
[`packages/chart-editor/src/index.test.ts`](../../packages/chart-editor/src/index.test.ts) checks them against the live pipeline:

| File                     | Role                                                    |
| ------------------------ | ------------------------------------------------------- |
| `sample.bms`             | The source chart.                                       |
| `sample.json`            | What `importChart` produces from it.                    |
| `sample.roundtrip.bmson` | The same chart exported to bmson.                       |
| `sample.edit.json`       | The chart after one retitle and one added note.         |
| `sample.edited.bms`      | What `exportChart` writes back out from that edit.      |

Regenerate them through the editor API rather than by hand — that is what keeps them honest.

### Audio playback

| File                                    | Covers                                                                                        |
| --------------------------------------- | --------------------------------------------------------------------------------------------- |
| `retrigger-same-key-cut.bms`            | BMS monophonic playback: a second trigger on the same lane cuts the first voice.               |
| `retrigger-different-key-overlap.bms`   | A different lane does not cut, even when both slots point at the same file.                    |
| `ogg-test.bms`                          | A chart whose `#WAV` names a non-wav codec, so the loader has to reach the Vorbis decoder.     |
| `kaleidbeat-frog-song.bmd`              | A KaleidBeat `.bmd` chart with no audio file: every `#WAVxx` is a synthesizer definition (piano with gates and a volume curve, a drum kit as BGM), with base-62 ids, `;` comments and spaced object data. The offline renderer plays it with a SoundFont. |
| `bolero.bmd` | Ravel's Bolero as a `.bmd` chart: all 340 bars of the 1929 Durand full score in 3/4 at quarter = 72 (about 14 minutes), every part of the orchestra a synthesizer definition. The melody plays on the seven keys, the rest as BGM. The definitions use what the score asks for: `A` fixed pans for the seats, `C` vibrato (CC 1), reverb and chorus sends, `E` the crescendo before the return to C, and `W` the trombone slides of the coda. |
| `prismatic-toybox/prismatic-toybox.bmd` | An original two-minute song for 7 KEY that uses most of what a `.bmd` chart can do, with its own pictures and sounds in one folder that plays on its own. The definitions use every letter (`P` `D` `B` `N` `V` `G` `A` `W` `E` `M` `C`) next to `.ogg` files. The chart adds BPM changes, a STOP, `#SCROLL` and `#SPEED`, 3/4 bars, the four kinds of long note with release sounds, mines, potions, dummies, invisible notes, FREE ZONEs, extra bar lines, `#EXRANK` changes, `#BGA` crops with `#BGAOVERFLOW`, texts, the song's own system sounds and two `#CONDITIONAL` blocks of four branches. |
| `coat-check/coat-check-*.bmd` | An original garage house track for 7 KEY, about two minutes at BPM 122 with a 58% swing, in a folder that plays on its own. It comes in five mixes, one for each difficulty: `beginner` is a dub on the eighths with one key at a time, `normal` has an organ lead, `hyper` is the original, `another` adds a busier riff and bass line and a piano solo, and `insane` fills the bass line with soft sixteenths, puts the congas and timbales on the keys and plays the solo in sixteenths. They mix 26 `.ogg` key sounds (drum machine, organ bass, string machine, and one minor ninth chord played at several pitches as from a sampler) with synthesizer definitions (piano, electric piano, organ, vibraphone, high strings, hand percussion). The high strings swell on `E` curves and lean into their notes on `W` curves. `#WAVCMD` cuts the whole bass line out of three long notes by pitch, volume and length, and `#EXWAV` plays the chords, the hi-hats and each repeat of the echo at their pitch, level and side. In `hyper`, `another` and `insane`, one `#CONDITIONAL` block of three branches moves more or fewer sounds of the last chorus to the keys; every branch sounds the same. |

## Audio assets

| File                                                       | Used by                                                                          |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `sample.wav`                                               | The default keysound for most charts, and the chart-audio-renderer's reference sample.  |
| `branch.wav`, `right.wav`, `wrong.wav`                     | Secondary keysounds, mostly for telling control-flow branches apart by ear.       |
| `retrigger_a.wav`, `retrigger_b.wav`                       | The 2.2 s samples the retrigger charts need in order to overlap at all.           |
| `ogg-test.ogg`                                             | The Vorbis sample `ogg-test.bms` declares.                                        |
| `negative-bpm-beep1.wav`, `negative-bpm-beep2.wav`, `negative-bpm-bgm.wav` | The keysounds and the BGM of the `negative-bpm-*.bms` charts. |
| `render-codec-test.mp3` / `.ogg` / `.opus`                 | The chart-audio-renderer's per-codec decode cases, and its missing-`.wav` fallback case. |

`prismatic-toybox/` and `coat-check/` keep their files to themselves. Their songs, charts, pictures and sound files are original, contain no third-party media and are dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The sounds were synthesized from oscillators and noise. The folders hold no SoundFont, whose license is its own: the charts play with the player's default one.

## Video assets

`bga-hevc.mp4` and `bga-vp9.webm` are generated 16×16 red clips (two frames at 1 fps), used by `player-terminal/src/bga-video.test.ts` to exercise real HEVC and VP9 decoding and the first-frame limit. They contain no third-party media. Regenerate with FFmpeg color input, `-frames:v 2 -pix_fmt yuv420p`, and respectively `-c:v libx265 -tag:v hvc1` or `-c:v libvpx-vp9`.

`bga-mpeg1.m1v`, `bga-mpeg1.mpg` and `bga-mpeg2.m2v` are generated 32×32 clips (25 fps, 20 frames) that change from red to blue at 0.4 seconds, with B-frames. The first and last are bare MPEG streams, which carry no container timestamps. Terminal tests verify that each frame plays at the rate of the video. They contain no third-party media. Regenerate with:

```bash
src='color=red:s=32x32:r=25:d=0.4[a];color=blue:s=32x32:r=25:d=0.4[b];[a][b]concat=n=2:v=1'
ffmpeg -f lavfi -i "$src" -c:v mpeg1video -bf 2 -g 10 -bitexact bga-mpeg1.m1v
ffmpeg -f lavfi -i "$src" -c:v mpeg1video -bf 2 -bitexact bga-mpeg1.mpg
ffmpeg -f lavfi -i "$src" -c:v mpeg2video -bf 2 -g 10 -bitexact bga-mpeg2.m2v
```

`bga-bordered.webm` is a generated 32×32 VP9 clip with a black border and a 16×16 center that changes from red to green (two frames at 2 fps). Terminal tests verify native crop coordinates and late streaming frames against it. Generate red and lime 16×16 FFmpeg color inputs, each with `r=2:d=0.5,pad=32:32:8:8:color=black`; concatenate with `[0:v][1:v]concat=n=2:v=1:a=0` and encode with `-c:v libvpx-vp9 -lossless 1 -pix_fmt yuv420p`. It contains no third-party media.

`bga-crop-colors.webm` is a generated 512×256 VP9 sheet (10 fps, 16 seconds, no audio). A 128×128 tile at `(256, 0)` changes from red to green at four seconds against black. Browser E2E tests cut nested 64×128 views from its native coordinates, start the two overlays at different times and retrigger the first. The moving Canvas crop and independent playheads must preserve the expected color sequence. No third-party media is included. Regenerate it with:

```sh
ffmpeg -f lavfi -i 'color=c=black:s=512x256:r=10:d=16' -vf "drawbox=x=256:y=0:w=128:h=128:color=0xed174b:t=fill:enable='lt(t,4)',drawbox=x=256:y=0:w=128:h=128:color=0x16cf63:t=fill:enable='gte(t,4)'" -c:v libvpx-vp9 -lossless 1 -pix_fmt yuv420p -an bga-crop-colors.webm
```

`exbmp-video.webm` is a generated 256×256 VP9 clip (4 fps, 4 seconds, no audio). Four vertical bands contain white, red/green, black and white; the colored band changes from red to green at two seconds. Browser tests key white before cropping, preserve unselected black, switch from a placed alias to the whole movie, and draw a keyed base against the black viewport. It contains no third-party media. Regenerate with:

```sh
ffmpeg -f lavfi -i 'color=c=white:s=256x256:r=4:d=4,drawbox=x=64:y=0:w=64:h=256:color=0xed174b:t=fill:enable=lt(t\,2),drawbox=x=64:y=0:w=64:h=256:color=0x16cf63:t=fill:enable=gte(t\,2),drawbox=x=128:y=0:w=64:h=256:color=black:t=fill' -c:v libvpx-vp9 -lossless 1 -pix_fmt yuv444p -an exbmp-video.webm
```

## Authored EXBMP images

`exbmp-rgb.png` is a 256×256, 4-bit indexed Adam7 PNG without encoded alpha. A blue border surrounds four vertical gray/gray/black/green stripes. The first gray stripe lies on the inclusive ±8 RGB key boundary; the second is outside it.

`exbmp-alpha.png` is an RGBA8 PNG with the same border and black/green stripes. Its first two stripes share RGB `(255, 228, 173)` with alpha 64 and 65, respectively, verifying exact alpha matching and preservation of the adjacent value. Both images are authored fixtures without third-party media. Browser tests cover all four renderer families, aliases, disabled all-zero keys and the black viewport behind a keyed base.
