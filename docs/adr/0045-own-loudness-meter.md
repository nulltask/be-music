[日本語版](./0045-own-loudness-meter.ja.md)

# Measure the loudness analysis mix with Be-Music's own meter

Loudness normalization renders a chart's AUTO play mix offline and measures its integrated loudness and true peak while the play loads ([loudness normalization](../player-web-media.md#loudness-normalization)). The chart waits for the result, so the analysis is on the path from pressing PLAY to the first note.

ffmpeg.wasm's `ebur128` filter measured the mix at first. It took 0.7 to 1.0 s of a 2-minute chart's 1.8 s analysis. About three quarters of that went to its 4x oversampled true peak, which runs on the one single-threaded ffmpeg.wasm instance and cannot be split. The measurement also needed the whole mix interleaved into one 55 MiB buffer, the core's download and compile on the page's first analysis, and a place in the ffmpeg queue behind any BGA transcode.

Be-Music measures the mix with its own meter (`runtime/loudness-meter.ts`), after ITU-R BS.1770:

- **Integrated loudness**: BS.1770's K-weighting, derived for the mix's rate as libebur128 does, 400 ms blocks every 100 ms, an absolute gate at −70 LUFS and a relative gate 10 LU under.
- **True peak**: BS.1770 Annex 2's 4x polyphase interpolation filter. Stretches of 10 ms are read loudest first, and one too quiet to interpolate past the peak found so far is skipped, which keeps the result exact.
- **In segments**: the render already splits a long mix into segments that render side by side. Each segment is measured in the shared worker pool ([ADR 0010](./0010-browser-task-pool.md)) as soon as it has rendered, and the segments' 100 ms block powers and peaks join into the mix's result. Segments start on a 100 ms block, and the filters settle over the segment's pre-roll.
- **At the samples' rate**: the mix renders at the rate its samples decoded at, the play's `AudioContext` rate, instead of a fixed 48 kHz. Resampling every voice was the render's largest cost at 44.1 kHz, and rendering at 24 kHz was slower still.

```mermaid
flowchart LR
  subgraph render[OfflineAudioContexts]
    s1[Segment 1]
    s2[Segment 2]
    s3[Segment 3]
  end
  subgraph pool[Worker pool]
    m1[Meter 1]
    m2[Meter 2]
    m3[Meter 3]
  end
  s1 --> m1
  s2 --> m2
  s3 --> m3
  m1 --> join[Gate the blocks, take the peak]
  m2 --> join
  m3 --> join
```

A 2-minute chart's analysis went from 1.8 s to 0.65 s. Against `ebur128` the integrated loudness agreed to within 0.04 LU on synthetic signals and a real chart. The true peak agreed to within 0.1 dB on the chart and read 0.3 to 0.8 dB under `ebur128`'s on wideband synthetic signals, where `ebur128`'s resampler overshoots a crest that falls between samples. The analyzer version (`bs1770-js-v1`) and the render rate are part of the measurement's cache key, so every chart measures once again.

The meter is written for speed and has not been checked against every requirement of BS.1770-5, so Be-Music does not claim compliance, as it did not with `ebur128`.

## Considered options

- **Keep `ebur128`**: an established implementation, but its true peak is the slowest step and cannot run in parallel.
- **`ebur128` without the true peak**: about a third of the time, but the normalization's peak ceiling needs a true peak.
- **Several ffmpeg.wasm instances, one per segment**: parallel, but each instance costs a core's memory and compile, and `ebur128` prints only a whole stream's integrated loudness, which segments cannot join.
- **A 1 dB true-peak shortcut** (oversample only stretches within 1 dB of the peak so far): about as fast on music, but it read hi-hat bursts up to 1.8 dB low and white noise 2.4 dB low. Moving the meter off the main thread made the exact skip affordable.
- **Rendering at 24 kHz**: less to render, but resampling 44.1 kHz samples made the render slower.
