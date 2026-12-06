[Japanese version](./loudness-normalization.ja.md)

# Loudness normalization

[Browser player audio, BGA, and recording](./player-browser-media.md)

<details>
<summary>Table of contents</summary>

- [Overview](#overview)
- [Settings](#settings)
- [Gain](#gain)
- [Plays that are analyzed](#plays-that-are-analyzed)
- [The analysis mix](#the-analysis-mix)
- [Measurement](#measurement)
- [Kept measurements](#kept-measurements)
- [During a play](#during-a-play)
- [Host API](#host-api)
- [Bemuse ReplayGain](#bemuse-replaygain)
- [Diagnostics](#diagnostics)
- [Limits](#limits)

</details>

## Overview

Loudness normalization plays each chart at one fixed gain, so charts mastered at different levels sound about as loud. It follows ReplayGain 2.0: the gain brings the chart's AUTO play mix to −18 LUFS. The browser player is the only player that implements it, and it is off by default.

Neither LR2 nor beatoraja has this feature, so its policy is Be-Music's own ([reference compatibility](../AGENTS.md#reference-compatibility-rules)). It changes only the level the chart plays at. Judgment, scores, replays and fingerprints do not depend on it.

```mermaid
flowchart TD
    A[Samples decoded] --> B{Normalization on?}
    B -- No --> U[Gain 1]
    B -- Yes --> C[Plan the AUTO play mix]
    C --> D{Kept measurement?}
    D -- Yes --> G[Compute the gain]
    D -- No --> E[Render segments offline]
    E --> F[Measure each segment in a worker]
    F -- Measured --> K[Keep the measurement] --> G
    F -- Silent --> U
    E -- Failed --> U
    G --> S[Set before the chart starts]
    U --> S
```

## Settings

| Options → Audio                      | `PlaySessionOptions`     | Values        | Default |
| ------------------------------------ | ------------------------ | ------------- | ------- |
| Loudness normalization (next play)   | `loudnessNormalization`  | on / off      | off     |
| Loudness offset (dB), shown while on | `loudnessOffsetDb`       | −12 to +12 dB | 0       |
| (no UI)                              | `loudnessAnalysisWaitMs` | ms            | 15,000  |

- A setting applies from the next play: the gain is fixed before a chart starts.
- The offset is clamped to ±12 dB (`LOUDNESS_OFFSET_MAX_DB`). A value that is not a finite number counts as 0.
- When `loudnessNormalization` is omitted, the play runs no analysis and sounds as before.

## Gain

The gain comes from the mix's integrated loudness (`L`, LUFS) and true peak (`P`, dBTP), measured before `#VOLWAV`:

| Constant (`LOUDNESS_POLICY`) | Value    | Why                                                                                  |
| ---------------------------- | -------- | ------------------------------------------------------------------------------------ |
| `targetLufs`                 | −18 LUFS | ReplayGain 2.0's reference level                                                     |
| `peakCeilingDbtp`            | −3 dBTP  | The samples in a play do not always start exactly when the analysis assumed          |
| `maxBoostDb`                 | +12 dB   | Keeps a very quiet mix, or one that is mostly silence, from being raised without end |

- **Requested**: `targetLufs + offset − L`, the gain that brings the mix to the target.
- **Peak limited**: `peakCeilingDbtp − P`, the most gain that keeps the true peak at the ceiling.
- **Applied**: the smallest of the requested gain, the peak-limited gain and `maxBoostDb`.

- The three bounds are reported as `limitedBy`: `target`, `peak` or `boost`, whichever set the applied gain.
- There is no lower bound: a loud mix may be turned down by any amount. The gain never lifts the true peak above −3 dBTP, and a mix whose true peak is already above it is turned down at least that far.
- The offset moves only the target. The peak ceiling and the boost cap still apply, so a loud chart may come up by less than the offset asks.
- `#VOLWAV` (with a Bemuse ReplayGain folded in) is a linear gain after every compressor, so it moves the loudness and the true peak by the same number of dB. The play adds it to the measurement (`offsetLoudnessMeasurement`) before it works the gain out. One measurement therefore serves a chart at any `#VOLWAV`, and a chart at `#VOLWAV 50` comes out at the same level as at 100 until a bound applies.
- A measurement that is not finite, or a `#VOLWAV` of 0, gives unity.

Examples at offset 0 and `#VOLWAV 100`:

| `L` (LUFS) | `P` (dBTP) | Applied | Bound    |
| ---------- | ---------- | ------- | -------- |
| −10        | −0.5       | −8 dB   | `target` |
| −18        | −5         | 0 dB    | `target` |
| −24        | −12        | +6 dB   | `target` |
| −24        | −1         | −2 dB   | `peak`   |
| −40        | −30        | +12 dB  | `boost`  |

At offset +8, the first row asks for 0 dB, but the true peak allows −2.5 dB at most, so the gain is −2.5 dB (`peak`).

## Plays that are analyzed

A play with normalization on is analyzed unless the analysis cannot reproduce its mix. These plays run no analysis and play at unity:

- LR2's SILENT judge timing adjustment, which plays no samples.
- A NONSTOP course stage, whose stage fades and FIT rates the mix does not model.
- A PRACTICE play of picked bars, which decodes only those bars' samples.

## The analysis mix

The analysis mix is what an AUTO play of the chart sounds before the normalization gain and the player's master volume. `runtime/loudness-render.ts` builds it from the play's own code, so it hears the same routing and gains the play does.

**What it plays** (`planLoudnessMix`):

- Every sample trigger an AUTO play queues: BGM and the keysounds of every playable lane. Invisible notes are left out, and so is everything past an LR2 tempo reversal.
- The `#xxx97` / `#xxx98` volume changes, each queued before a sample at the same time.
- Each sound at its time on the output clock at the play's tempo and sample playback rate.
- The mix ends when its last sample has rung out, bmson slices by their own length.
- A sample that did not decode is silent in the play too, so the mix leaves it out. A chart with a file missing for good is still normalized.

**How it sounds it:**

- A `WebAudioSession` plays the sounds through an audio bus built like the play's: the same compressor mode, engine, stages, parameters and bus volumes. `#WAVCMD` / `#EXWAV` gains, monophonic retriggers, bmson slices and LRX voices are those of the play.
- It renders in a stereo `OfflineAudioContext` at unity master gain, before `#VOLWAV`.
- The rate is the one most of the mix's samples decoded at, which is the play's `AudioContext` rate, so no sample is resampled. With no decoded sample it is 48 kHz.
- The render queues each sound about 2 s before it plays and stops every second to queue more, as the play's engine queues ahead of the audio clock. Queueing a whole chart at once made a long chart render many times slower.

**Segments:**

- A mix of 40 s or more renders in segments side by side, each in its own `OfflineAudioContext`, which the browser renders on a thread of its own.
- There are at most four segments, and at most one fewer than the device's cores. Each keeps 20 s or more and starts on a 128-frame render quantum and a 100 ms block of the meter.
- A segment's render begins 2 s before the part it keeps. It starts the sounds still ringing there partway, as a play that seeks there does, so its compressors have settled when its part begins.

## Measurement

Be-Music measures the mix with its own meter (`runtime/loudness-meter.ts`), after ITU-R BS.1770. [ADR 0045](./adr/0045-own-loudness-meter.md) records why it replaced ffmpeg's `ebur128`.

- **Integrated loudness**: BS.1770's K-weighting, with the filters derived for the mix's rate as libebur128 derives them; 400 ms blocks every 100 ms; an absolute gate at −70 LUFS and a relative gate 10 LU under the mean of the blocks that pass it.
- **True peak**: BS.1770 Annex 2's 4x polyphase interpolation filter (four phases of 12 taps), and the samples themselves. It skips stretches whose samples are too quiet to interpolate past the peak found so far, so it reads what reading every sample would.
- Each segment is measured in the shared worker pool ([ADR 0010](./adr/0010-browser-task-pool.md)) as soon as it has rendered. The segments' 100 ms block powers and peaks join into the mix's result.
- A silent mix (every block under the absolute gate) or a sample that is not a finite number is no measurement: the play plays at unity.

Nobody has checked the meter against every requirement of BS.1770-5, so Be-Music does not claim full compliance. Against `ebur128`, the integrated loudness agreed to within 0.04 LU on test signals and a real chart. The true peak agreed to within 0.1 dB on the chart, and read 0.3 to 0.8 dB under `ebur128` on wideband synthetic signals, where `ebur128`'s resampler overshoots.

## Kept measurements

A chart is measured once, and later plays use the kept measurement until anything that shapes the mix changes.

**Key**: a SHA-256 of these parts (`resolveLoudnessCacheIdentity`):

| Part                   | What it covers                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `schemaVersion`        | The record's shape (`LOUDNESS_CACHE_SCHEMA_VERSION`, 1)                                                            |
| `analyzerVersion`      | The meter (`LOUDNESS_ANALYZER_VERSION`, `bs1770-js-v1`)                                                            |
| `mixVersion`           | The rules of the mix (`LOUDNESS_MIX_VERSION`, `web-audio-mix-v3`)                                                  |
| `chartHash`            | The mix's sounds and settings: format, tempo, playback rate, bus settings, the slots it plays and every sound time |
| `audioAssetsHash`      | Each played sample's decoded PCM, or `missing` for one that did not decode                                         |
| `sampleRate`, channels | The rate the mix rendered at, and stereo                                                                           |

- A file changed under the same name measures again, because its PCM is part of the key. Once a missing file decodes, the chart measures again.
- `#VOLWAV`, the offset, the policy constants and the master volume are not part of the key: changing them measures nothing again.
- Bump `LOUDNESS_ANALYZER_VERSION` when the meter's results change, and `LOUDNESS_MIX_VERSION` when what the mix plays or how it sounds changes. Old records then stop matching.

**Record** (`LoudnessCacheRecord`): the key's parts, plus `integratedLufs`, `truePeakDbtp`, `durationSeconds` and `analyzedAt` (ms since the epoch). A record is used only when every part matches and its numbers are finite.

**Store**: `configureLoudnessMeasurementStore` sets where records are kept: an object with `get(key)` and `set(key, record)`. The web player keeps them in IndexedDB (`be-music-loudness`). Without a store they last for the page. Without Web Crypto there is no key, so the mix is measured and not kept.

**Within a page:**

- Plays of the same mix share one measurement in progress. A play that joins it follows its progress from where it has come.
- A failed measurement is not kept, and the same mix is not measured again for 5 minutes.
- A measurement finishes and is kept even when its play stopped waiting for it.

## During a play

The analysis starts once the play's samples have decoded, alongside the BGA preload. The chart starts after the gain is settled.

```mermaid
sequenceDiagram
    participant P as Play
    participant A as Analysis
    participant S as Store
    P->>A: Start (samples decoded)
    A->>S: Look up the key
    alt Kept
        S-->>A: Record
    else Not kept
        A->>A: Render and measure
        A->>S: Keep the record
    end
    A-->>P: Gain (or unity)
    P->>P: Set the gain, start the chart
```

- **Wait**: the chart waits for the analysis for at most `loudnessAnalysisWaitMs` (15 s). Past it, the play plays at unity.
- **Loading progress**: the play stays on NOW LOADING. After the samples decode (70%), the BGA preload and the analysis each fill half of the rest, up to 95%. The play reports 100% once it is ready to start. The analysis advances as each segment renders, at each 1 s stop, and as each segment is measured. A kept measurement, a skip or the wait limit fills its half at once.
- **Gain**: the gain multiplies `#VOLWAV` at the bus's master-gain stage, after every compressor and before the recording tap, so a recording captures the normalized mix. It is set once before the chart starts and never changes during the play.
- **Unity**: the play plays at gain 1 when the analysis fails, is skipped, runs out of time, or is not run.
- System sounds, the select screen's BGM and chart previews keep their level.

## Host API

From `@be-music/player-browser`:

- `PlaySceneSettings.loudnessNormalization`, `loudnessOffsetDb`, `loudnessAnalysisWaitMs`: the settings above.
- `PlaySceneEvents.loudnessAnalysis(status)`: `analyzing` once the mix has to be measured, then `ready` (a measured gain) or `fallback` (unity). A kept measurement reports only `ready`.
- `PlayScene.skipLoudnessAnalysis()`: stops waiting, and the play plays at unity. It does nothing once the gain is settled. The web player offers no button for it.

From `@be-music/player-browser/audio`:

- `configureLoudnessMeasurementStore(store)`, with the types `LoudnessMeasurementStore` and `LoudnessCacheRecord`.
- `LOUDNESS_OFFSET_MAX_DB`, for a settings UI.

## Bemuse ReplayGain

A Bemuse server song's ReplayGain (Options → "Bemuse ReplayGain") is folded into `#VOLWAV`, so normalization takes precedence over it. The song plays at −18 LUFS whether Bemuse ReplayGain is on or off, unless a bound applies, and switching it measures nothing again.

Bemuse's own formula adds 4 dB on top of the ReplayGain, so with normalization on, a Bemuse song can sound about that much quieter than in Bemuse. How much depends on the reference level the server's ReplayGain was computed for, which Be-Music does not know.

## Diagnostics

The browser console logs each step under the `loudness` scope at info level, which it shows by default:

- Why a play is not analyzed.
- The plan: sounds, mix length, missing samples, `#VOLWAV` in dB, compressor mode and tempo.
- The cache hit or miss, or joining a measurement in progress.
- The measurement: mix length, loudness, true peak, time taken and analyzer.
- Whether the measurement was kept.
- The settled gain and how it came out: the measured values, the gain the target asks for, the most the peak ceiling allows, `limitedBy`, or why it fell back to unity (`wait limit`, `skipped`, `failed`, `failed recently`).
- The gain applied as the chart starts.

## Limits

- A mix shorter than 400 ms (one gating block) is not measured.
- A mix over 96 MiB of 32-bit stereo PCM is not measured: about 4 min 22 s at 48 kHz.
- A sample that starts slightly later in a real play than the analysis assumed can make the played true peak differ from the measured one. The −3 dBTP ceiling leaves room for that.
- The analysis is an AUTO play. A player's own play, with misses and empty-lane presses, can sound a slightly different mix.
