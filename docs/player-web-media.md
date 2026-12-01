[Japanese version](./player-web-media.ja.md)

# Browser player audio, BGA, and recording

[Browser player overview](./player-web.md)

<details>
<summary>Table of contents</summary>

- [Audio, BGA, and recording](#audio-bga-and-recording)
  - [Audio output](#audio-output)
  - [Loudness normalization](#loudness-normalization)
  - [BGA rendering](#bga-rendering)
  - [Recording and results](#recording-and-results)
  - [Leaderboard submissions](#leaderboard-submissions)
  - [BGA video transcode](#bga-video-transcode)
  - [BGA camera](#bga-camera)
  - [Audio service](#audio-service)

</details>

## Audio, BGA, and recording

### Audio output

Chart preview and gameplay use Web Audio.

- `@be-music/player-browser/audio` exports the platform audio session helpers (unrelated to the engine's internal `WebAudioSession`): `supportsSystemAudioSession`, `getSystemAudioSession`, and `applySystemAudioSessionType` feature-detect and set `navigator.audioSession.type`; `applySilentModePlayback(on)` sets `'playback'` (on) or `'auto'` (off). They swallow errors and are no-ops where the API is missing. Call them before creating or resuming an `AudioContext`, and again from the gesture that unlocks audio.
- The select screen's chart preview plays `#PREVIEW` (bmson `info.preview_music`), or sounds the chart in place when it names none. When the cursor moves to another chart naming the same file (the same source, chart folder and path, ignoring case), the preview plays on instead of starting over, moving to the new chart's `#VOLWAV` level; the charts of a track mostly share one. A chart that names none plays on the same way when it sounds the same as the chart playing: a chart of the same folder whose first seconds trigger the same files at the same times, slices and voices at the same level, whatever lanes its notes are on (as the terminal player's fallback signature does). Once the preview has played out, such a chart starts it again. The chart images (`#BANNER`, `#STAGEFILE`, `#BACKBMP`) are kept by file the same way, so moving between those charts keeps them shown instead of loading them again.
- Gameplay audio separates key, BGM, and master compressor stages in the default split topology.
- `?compressor=legacy` keeps the old single-compressor shape for comparison.
- `?compressor=off` disables compressor construction in the player.
- beatoraja theme audio uses the same browser bundle lookup for Lua `main_state.audio_play` / `audio_loop` calls, select BGM, navigation system sounds, decide BGM, and result jingles.

### Loudness normalization

**Options → Audio → Loudness normalization (next play)** (`PlaySessionOptions.loudnessNormalization`, off by default) plays each chart at one fixed gain, so charts mastered at different levels sound about as loud. It follows ReplayGain 2.0: the gain brings the chart's AUTO play mix to −18 LUFS. This is a Be-Music feature, and its policy is Be-Music's own: the gain also keeps the mix's true peak at −3 dBTP or lower, because the samples in play do not always start exactly when the analysis assumed, and it boosts by +12 dB at most.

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

- **Loudness offset (dB)** (`PlaySessionOptions.loudnessOffsetDb`, −12 to +12, 0 by default) moves the target: at +6 the gain aims at −12 LUFS. Most charts are mastered louder than −18 LUFS, so normalization usually turns them down, and the offset lets a player keep them louder. The peak ceiling and the boost cap still bound the gain, so a loud chart may come up by less than the offset. The offset is not part of the measurement or its key: changing it measures nothing again.
- The analysis mix is the play's own audio path. `runtime/loudness-render.ts` queues the chart's sample triggers (BGM and every lane's keysound, invisible notes left out, nothing past an LR2 tempo reversal) and its `#xxx97` / `#xxx98` volume changes at the play's tempo. A `WebAudioSession` sounds them through an audio bus built like the play's: the same compressor mode, stages, parameters and bus volumes. Both run in a stereo `OfflineAudioContext` at the rate most of the mix's samples decoded at, the play's `AudioContext` rate (48 kHz when none decoded), so no sample is resampled; routing, `#WAVCMD` / `#EXWAV` gains, monophonic retriggers, bmson slices and LRX voices are those of the play. The mix ends when its last sample has rung out. The render queues each sound about two seconds before it plays, stopping every second to queue more, as the play's engine queues ahead of the audio clock: a sound queued at the start would cost the render on every quantum until it plays, and queueing a whole chart at once made a long chart render many times slower. A mix of 40 s or more renders in segments side by side, each in its own `OfflineAudioContext` (the browser renders each on a thread of its own): up to four, one fewer than the device's cores, each keeping 20 s or more and starting on a 100 ms block of the meter. A segment's render begins 2 s before the part it keeps and starts the sounds still ringing there partway, as a play that seeks there does, so the compressors have settled when that part begins. It renders at unity master gain, before `#VOLWAV`: that stage comes after every compressor and only scales the signal, so the analysis adds `#VOLWAV` in dB to the measured loudness and true peak (`offsetLoudnessMeasurement`) and works the gain out from those. One measurement therefore serves a chart at any `#VOLWAV`.
- Be-Music measures the mix itself (`runtime/loudness-meter.ts`), after ITU-R BS.1770: the integrated loudness from K-weighting (BS.1770's filters, derived for the mix's rate as libebur128 does), 400 ms blocks every 100 ms, an absolute gate at −70 LUFS and a relative gate 10 LU under, and the true peak from BS.1770 Annex 2's 4x polyphase interpolation filter. Each segment is measured in the shared worker pool ([ADR 0010](./adr/0010-browser-task-pool.md)) as soon as it has rendered, beside the segments still rendering, and the segments' 100 ms block powers and peaks join into the mix's result. The true peak skips stretches whose samples are too quiet to interpolate past the peak found so far, so it reads what reading every sample would. Nobody has checked the meter against every requirement of BS.1770-5, so Be-Music does not claim full compliance. Against ffmpeg's `ebur128`, which measured the mix before ([ADR 0045](./adr/0045-own-loudness-meter.md)), the integrated loudness agreed to within 0.04 LU on sine, noise, long silent gaps, bass-heavy, hi-hat and inter-sample-peak signals and on a real chart. The true peak agreed to within 0.1 dB on the chart and read 0.3 to 0.8 dB under `ebur128`'s on the synthetic signals, where `ebur128`'s resampler overshoots: a sine whose crest falls between samples at −0.45 dBFS read +0.2 dBTP there and −0.27 dBTP here. A 2-minute chart's analysis took 0.65 s instead of 1.8 s. A mix shorter than 400 ms, a silent mix, or a mix over 96 MiB of 32-bit stereo PCM (about 4 min 22 s at 48 kHz) plays at unity and is not measured. A sample that did not decode is silent in the play too, so the mix is measured without it: a chart with a file missing for good is still normalized. The cache key notes such a sample as missing, so once its file decodes the chart measures again.
- Measurements are kept under a SHA-256 of the analyzer and mix versions, the rate the mix rendered at, the mix's sounds and settings (without `#VOLWAV`), and each played sample's decoded PCM, so a changed file measures again even under the same name. The web player keeps them in IndexedDB (`be-music-loudness`, through `configureLoudnessMeasurementStore`). Only measured values are kept: the target, the ceiling, the boost cap and the master volume are not part of the key. A failed measurement is not kept, and the same mix is not tried again for five minutes.
- The chart waits for the analysis for at most 15 s. Meanwhile the play stays on NOW LOADING, and its loading progress follows the analysis: after the samples decode, the BGA preload and the analysis each fill half of the rest, the analysis as each segment renders (at every 1 s stop of its render) and is measured. A kept measurement fills its half at once. A host can still stop the wait with `PlayScene.skipLoudnessAnalysis`; the web player offers no button for it. Past the wait, when skipped, or on any failure, the play plays at unity. A measurement under way still finishes and is kept for the next play.
- The gain multiplies `#VOLWAV` at the bus's master-gain stage, after every compressor and before the recording tap (a recording captures the normalized mix). It is set once before the chart starts and never changes during the play. System sounds, the select BGM and previews keep their level. A NONSTOP course, a PRACTICE play of picked bars and LR2 SILENT run no analysis, because the analysis does not reproduce their mix.
- A Bemuse server song's ReplayGain (Options → "Bemuse ReplayGain") is folded into `#VOLWAV`, so normalization takes precedence over it: the song plays at −18 LUFS whether it is on or off, unless the ceiling or the boost cap binds, and switching it measures nothing again. Bemuse's own formula adds 4 dB on top of the ReplayGain, so with normalization on a Bemuse song can sound about that much quieter than in Bemuse (how much depends on the reference level the server's ReplayGain was computed for, which Be-Music does not know).
- The browser console logs each step under the `loudness` scope at info level, shown by default: why a play is not analyzed, the plan (sounds, mix length, missing samples, `#VOLWAV` in dB), the cache hit or miss, the measurement with its time, whether the measurement was kept, and the settled gain with how it came out (measured loudness and true peak, the gain the target asks for, the most the peak ceiling allows, which bound applied, or why it fell back to unity). The gain applied as the chart starts is logged last.

### BGA rendering

BGA events can reference still images and video.

- Every BGA rect (LR2 `#DST_BGA`, beatoraja `bga`, the built-in frames) stands for the 256x256 BMS canvas: a still image whose long edge is at most 256 px keeps its pixel size on it, centered horizontally and top-aligned over black, while larger images and videos fill the rect ([format compatibility](./format-compat-bms.md#217-bga)).
- The default family renders the same chart BGA layer stack as LR2 skins inside its built-in BGA frame.
- BMS rendering applies `#BGAxx` sub-regions, EXBMP still-image/opaque-video transparent-color keys, channel-scoped A1–A4 ARGB and input-bound A5 SWBGA. SWBGA includes keyed video crops and remapped NONSTOP resources, with selection/animation ending at the stage boundary and FIT-adjusted animation/movie clocks. See [BMS support](bms-spec.md).
- bmson rendering uses `bga.bga_events`, `bga.layer_events`, and `bga.poor_events`; unlike BMS layer channels, bmson layer images preserve black pixels instead of treating black as transparent.
- A BGA video the browser can't play (`.wmv`, `.avi`, `.mpg`, …) is transcoded to H.264 with ffmpeg.wasm and its single-threaded `@ffmpeg/core`, and starts playing while the transcode is still running ([BGA video transcode](#bga-video-transcode)). The multithreaded core is not installed because its current 0.12.x build crashes in libx264. BGA video has no sound in any case.

### Recording and results

- The result screen opens after a short delay. Samples already playing ring out across the transition.
- With **Record every play** on, the player downloads an MP4 or WebM after each result. **Recorded result duration (s)** sets how long to record after the result entrance, including the fade to black. The default is 3 seconds. Set 0 to end the recording as soon as the entrance finishes. The live screen stays visible until the recording finishes. Native uses Synesthesia for the play and result while recording.
- See the [replay specification](./replay.md) for recording, downloads, and playback.

### Leaderboard submissions

Enable **Submit to Leaderboard** under Options → Leaderboard to submit completed manual plays. The setting defaults to off and takes effect at chart start, like replay auto-save. Sign in with a guest or regular account to submit.

**Submit when** controls which plays the browser sends. It also takes effect at chart start.

- **EX-SCORE improves (first play always)** is the default. The player uses the chart’s local best for the active ruleset from `be-music.chart-best-records` at chart start. It sends the first play and any play that exceeds that score.
- **Always** sends every eligible play.

Course runs bypass this filter because they rank on more than EX-SCORE and produce few requests. The filter (`shouldSubmitPlay` in `leaderboard-submit-rule.ts`) controls submissions. The Leaderboard decides how to list and rank each play. The status line reports when the browser skips submission.

When the result scene mounts, the browser rebuilds the fingerprint documents from the chart and checks them against the replay. If the server requests the chart document, the browser includes it when resending. The rank appears in the status line. [Leaderboard specification](./leaderboard.md)

The deployed Worker forwards `/api/*` and `/leaderboard/*` to the Leaderboard Worker through a Service Binding. With `pnpm player:web`, start the local Leaderboard with `pnpm --filter @be-music/app-leaderboard run dev` or set `LEADERBOARD_DEV_ORIGIN` to choose the proxy destination.

To keep a guest account, choose **Keep this account** in Options → Leaderboard and register a passkey or link Google or Discord. The Leaderboard then lists the plays under the account’s handle. **Sign in** opens Accounts and moves the guest plays from this browser to the account you sign into.

### BGA video transcode

When the browser can't decode a BGA video, `loadVideoTextureFromBytes` transcodes it to H.264 and plays the result in the same `<video>` / Pixi `VideoSource` path as a native video. With the host's workers installed (`configureBGAVideoWorkers` from `./compute`, whose entries call `runBGAVideoDecodeWorker()` / `runBGAVideoEncodeWorker()`) and Media Source Extensions in the browser, the transcode streams: the video plays fragmented MP4 through a `MediaSource` (`ManagedMediaSource` where there is one, as on iPhone) as the fragments come, so the BGA is ready as soon as its first frame is.

```mermaid
flowchart LR
  subgraph decode["Decode worker"]
    ffmpeg["ffmpeg.wasm"] --> device["Output device"]
  end
  subgraph encode["Encode worker"]
    webcodecs["WebCodecs H.264"] --> mux["Mediabunny fMP4"]
  end
  device -- "y4m frames" --> webcodecs
  device -- "libx264 fMP4" --> main
  mux -- "fMP4" --> main["Main thread<br/>MediaSource"]
  main --> video["video element"]
```

- The decode worker boots the stock ffmpeg.wasm core and registers a character device as ffmpeg's output, so each piece of output reaches JavaScript while `exec` is still running. The output is scaled to even dimensions and resampled to a constant frame rate of at most 60 fps, which keeps a variable-rate source in time.
- On a cross-origin isolated page, ffmpeg writes raw y4m frames that the encode worker encodes with WebCodecs (hardware first) and muxes with Mediabunny. The decoder waits on a `SharedArrayBuffer` counter (`Atomics.wait`) while it is more than a few frames ahead of the encoder, so no frame is dropped and raw frames don't pile up.
- Elsewhere (a browser that cannot isolate the page, such as Safari, which does not support `Cross-Origin-Embedder-Policy: credentialless`), or with "Use WebCodecs encoder" off, or when the WebCodecs encoder fails, ffmpeg encodes with its own libx264 straight to fragmented MP4. Encoding on the decoding thread paces the decode by itself.
- The media source declares a provisional duration until the stream ends, so a cue seeking past what has been transcoded waits there for the frames. The same bytes on several tracks share one transcode, two transcodes run at a time, and closing the last video using one cancels it.
- Without the workers or MSE, or when the stream fails before its first frame, the whole file is transcoded before it plays (the earlier path).
- **Transcode quality** (Options → Advanced → BGA video transcode; Low, Standard by default, High, Very high) sets what every path spends: libx264's `-crf` (34, 30, 25, 21; `resolveBGATranscodeCRF`) and the WebCodecs encoders' bitrate (0.05, 0.08, 0.15, 0.25 bits per pixel per frame, at least 500 kb/s; `estimateBGATranscodeBitrate`). It applies to the next chart loaded; a stream already transcoded at another quality is not reused.

### BGA camera

Options → **Camera** shows a camera in the play's BGA frame in place of the chart's BGA: a webcam on the hands to show the keys being played, or on the face for a stream. It works with every skin: the built-in Synesthesia, Plain and Native, LR2 skins and beatoraja skins.

```mermaid
stateDiagram-v2
    [*] --> off
    off --> standby: turned on
    standby --> starting: a play shows
    starting --> live: getUserMedia
    starting --> denied: refused
    starting --> missing: not connected
    live --> standby: the play leaves
    live --> missing: unplugged / track ended
    missing --> starting: plugged in again
    live --> off: turned off
```

- **One way in.** The app's `BGACameraService` (`services/bga-camera.ts`) opens the camera with `getUserMedia` and hands the `MediaStream` to the play through `PlayScene.setBGACamera({ stream, mirror })`. The scene wraps it in a `BGACameraFeed` (`media/bga-camera.ts`: a muted `<video>` and a Pixi `VideoSource`, as a chart's video BGA is) and puts it on the play session (`bgaCamera`). `renderBGA` (built-in and LR2 play screens) and the beatoraja BGA layer then draw the feed's texture in every BGA rect instead of the chart's BGA, fitted whole on black (`fitBGACameraRect`), and pause the chart's videos; a Be-Music Skin that composites the BGA itself (`drawsBGA`, the Native skin) gets a 256x256 canvas of it as `frame.bga.base`. It shows whatever the BGA setting and whether the chart has a BGA, and a built-in skin draws its BGA frame for it. Mirror flips the texture (`groupD8.MIRROR_HORIZONTAL`), so no sprite changes.
- **When the camera is on.** Only while the setting is on and a play is on the stage: the scene router's `setScene` tells the service which scene shows, so the camera closes on the select, decide and result screens, and a retry takes the open camera over without opening it again. Turning the setting, the camera or the mirror changes applies from the next frame, during a play too.
- **Choosing the camera.** The list comes from `enumerateDevices` and follows `devicechange`. Until the player allows the camera once, browsers list cameras without names, so the folder has an **Allow camera access** button that asks once and closes the camera again; it is disabled once the names are known. The pick is kept by `deviceId` and by name, so a camera whose id the browser changed is found again (`pickCamera` in `bga-camera-settings.ts`).
- **Losing the camera.** A camera unplugged during a play, or whose permission is taken back, ends its track: the service closes it, the play shows the chart's BGA again from the next frame, and the status line says so. A picked camera that is not connected is waited for and opens when it is plugged in.
- **Preview.** While **Show camera in BGA** is on and the Camera tab shows, the tab previews the picked camera, mirrored as the play would show it, so a camera can be framed before a play; there is no button to press. It shares the play's camera when one shows it, and stops when the setting is turned off, when the tab is left or the dialog closes (the preview is no longer laid out), or when the camera goes away.
- **Resolution and aspect ratio.** **Camera resolution** (the camera's own, 480p, 720p, 1080p) and **Camera aspect ratio** (the camera's own, 4:3, 16:9, 1:1) are asked of the camera as `ideal` constraints (`cameraConstraints`), so a camera that cannot give them opens at its nearest. A change opens the camera again with them.
- **Privacy.** The picture goes only to the play's canvas; nothing sends it anywhere. A Capture recording records the canvas, so it includes the camera in the BGA frame.
- **Cross-origin isolation.** A `MediaStream` is not a cross-origin resource, so COEP `credentialless` does not affect it. Checked in Chromium with its fake camera (`--use-fake-device-for-media-stream`) with the page cross-origin isolated.
- **Replays and ghosts.** A replay plays on the same play scene, so it can show the camera too; a ghost's playfield or pacemaker draws no BGA of its own and is not affected.

### Audio service

`createAudioService()` (`@be-music/player-browser/audio`) is the one way the player plays sounds outside a play's chart ([ADR 0007](./adr/0007-one-system-audio-context.md)). The scene sessions play through it: every select, decide, play and result screen (a play opens its own graph through `openPlayGraph`). The web player creates one service at start-up and hands it to every scene made on it, and sets a beatoraja theme's files on it (`setTheme({ files })`) for the path-only cues and select BGM of the beatoraja select screen and the skin sounds of the beatoraja select, decide, play and result screens.

```mermaid
flowchart LR
  subgraph system["System context, shared"]
    bgm[BGM] --> duck[Duck under preview]
    duck --> music[Music bus]
    jingle[Jingles] --> music
    preview[Chart preview] --> music
    music --> analyzer[Analyzer]
    cue[Cues, skin sounds] --> cues[Cue bus]
  end
  subgraph play["Play context, per play"]
    samples[Chart samples] --> bus[Audio bus]
  end
  music --> master[Master volume]
  cues --> master
  bus --> master
```

- The system context is created on first use, so a page without a user gesture does not start one the browser refuses. Each sound is decoded once per bytes (or theme file), and a failed decode is remembered.
- `setTheme({ sounds, files })` sets the theme's `SystemSoundSet` (player-scene-model) and, for a beatoraja theme, its files. `playCue(slot)` plays a cue of that set once. `playBGM` and `playJingle` take a slot or a resolved `SystemSound`. A sound given by path, such as a beatoraja theme's cues, is read from the theme's files.
- `playBGM(sound, { owner, volume, loop, duckUnderPreview })` keeps one BGM. A new one replaces it; the same one again keeps playing and only its owner and level change. It goes silent while a chart preview is audible, unless `duckUnderPreview` is `false`.
- `skinSounds.play` / `loop` / `stop` are a beatoraja skin's `main_state.audio_*` calls; `skinSounds.owned(owner)` makes the same calls with an owner.
- `preview.focus(target, owner)` drives the one `ChartPreviewEngine`. `analyzer.sample(now)` reads the music bus for audio-reactive Be-Music Skins.
- `openPlayGraph(chart, mode, busOptions, { owner })` opens a play's own `interactive` context and audio bus with `#VOLWAV` applied, and an analyzer on the bus output. `close({ delayMs, beforeClose })` ends it once the tail has rung out.
- `chartSamples` keeps the decoded samples of the play played last, so a quick retry (F5, R on the result) or a play of another chart of the same track (NORMAL → HYPER) does not decode them again ([#953](https://github.com/nulltask/be-music/issues/953)). It keeps each decode under the audio file a `#WAV` path resolves to (through the chart's folder, `#PATH_WAV` and the codec fallbacks), by identity, so two charts share a decode only when their paths resolve to the very same file: a same-named file in another folder, or another `#PATH_WAV`, decodes again. `chart/play-audio.ts` claims it with every file the play may sound: the decodes of those files it holds stay, and every other one goes before the play decodes, so the cache holds one play's samples at most and another `#RANDOM` branch does not add to it. A play from another source (the dropped folder or archive, by identity) or at another context sample rate releases everything first. The cache keeps the raw decodes only: each play still draws its own RANDOM, stretches for keep pitch, applies `#WAVCMD` / `#EXWAV` to new buffers, and records a new replay. The samples sit through the select screen while its cursor is on a chart of the same track (the same source and folder); the preview's focus on any other chart, or on none, releases them (`chartSamples.keepTrackOf`). The PRACTICE bar picker claims it for its chart as a play of it would, so the bar auditions take what the last play decoded, and the play that follows (Start practice) takes what the auditions decoded: the two decode each file once between them. The web player calls `chartSamples.release()` on `pagehide`; a SILENT play releases it, and `dispose()` does too.

  ```mermaid
  stateDiagram-v2
    [*] --> Empty
    Empty --> Holding: play of a chart
    Holding --> Holding: retry of the same chart
    Holding --> Holding: another chart (released first)
    Holding --> Empty: select screen, pagehide, SILENT, dispose
  ```

- `stopOwned(owner)` stops everything an owner started: its BGM, jingles, cues and skin sounds, the preview it focused, and its play graphs that are not closing yet. A scene calls it on exit, since closing a context no longer stops its sounds. A sound started without an owner plays out, such as the decide cue as the select screen leaves. `dispose()` stops everything and closes every context.
