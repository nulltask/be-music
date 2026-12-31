[Japanese version](./player-browser-media.ja.md)

# Browser player audio, BGA, and recording

[Browser player overview](./player-browser.md)

<details>
<summary>Table of contents</summary>

- [Audio, BGA, and recording](#audio-bga-and-recording)
  - [Audio output](#audio-output)
  - [Loudness normalization](#loudness-normalization)
  - [BGA rendering](#bga-rendering)
  - [Recording and results](#recording-and-results)
  - [Scoreboard submissions](#scoreboard-submissions)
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
- **Options → Audio → Compressor → Engine** (`PlaySessionOptions.audioCompressorEngine`) picks what runs the compressors. **Low latency** (the default) runs them in an audio worklet with no look-ahead, so a keysound leaves the bus on the sample it starts. **Browser (look-ahead)** uses the browser's `DynamicsCompressorNode`, whose fixed 6 ms pre-delay (Chromium, Firefox and WebKit) delays the sound by 12 ms through the split topology and 6 ms through the legacy one. Both take the same parameters, and the low-latency engine soft-clips the last stage under full scale to catch the peaks its attack lets through. A browser without audio worklets uses the native compressors.
- **Options → Audio → Output buffer (next play)** (`PlaySessionOptions.audioOutputBuffer`) picks the buffer the play's own context renders through. **Standard** (the default) asks for `latencyHint: 'interactive'`. **Small** asks for `latencyHint: 0`, the smallest buffer the browser offers. In Chromium on macOS that halves the buffer from 256 to 128 frames: `baseLatency` drops from 5.8 to 2.9 ms, `outputLatency` from 24 to 16 ms, and the measured output latency from about 24 to about 18.5 ms. Hints from 3 ms up keep the 256-frame buffer. With less in reserve, a busy moment can underrun. In a one-minute stress chart (about 100 overlapping two-second samples, low-latency compressors on), neither buffer underran while the chart sounded, but the small one underran once or twice, for 3–11 ms, while the play loaded or handed over to the result screen. The audio service's system context keeps `interactive`, so the select screen and the result screen do not take that risk. Verified only in Chromium on macOS; other browsers may offer no smaller buffer, and then both settings behave the same.
- beatoraja theme audio uses the same browser bundle lookup for Lua `main_state.audio_play` / `audio_loop` calls, select BGM, navigation system sounds, decide BGM, and result jingles.

### Synthesized sounds of `.bmd` charts

A KaleidBeat `.bmd` chart may define its sounds as synthesizer notes instead of audio files ([KaleidBeat extensions](./research/kaleidbeat-extensions.md#bmd-synthesis)). A play renders them once its samples are decoded (`chart/bmd-synthesis.ts`) and plays each as an `AudioBuffer`, through the same bus as a sample.

- **Font.** The file the chart's `#SOUNDFONT` names, read from the chart's folder or archive. Otherwise the default font, fetched from the player's own origin at `/soundfont/`; the service worker keeps it ([Installing the player](./player-browser.md#installing-the-player)). When neither loads, the play goes on without those sounds and logs a warning.
- **Code.** `@be-music/audio-synth` and its synthesizer load on the first play that needs them, so no other play downloads them.
- **Rendering.** It runs on the main thread in slices of 12 ms while the loading screen shows. The renders of the chart played last are kept, so a retry does not render again.
- **Tempo.** With **Keep pitch**, a sound with a gate or a curve is rendered at the play's tempo instead of being stretched. With **Pitch follows tempo (LR2)** it is rendered at the chart's BPM and played at the play's rate, as a sample is.
- **Loudness normalization** measures them with the samples.
- The select screen's preview of a chart without a preview file and the PRACTICE bar auditions render them too.

### `#MIDIFILE`

A play renders the MIDI file a chart names with `#MIDIFILE` while its samples decode (`chart/midi-file.ts`), and waits for it before the chart starts. The file then plays as one long BGM from second 0 of the chart. [ADR 0069](./adr/0069-midi-file-background-sound.md) says how it follows seeks, the tempo and NONSTOP stages.

- **Font.** As for `.bmd` sounds. The font is looked up only when the MIDI file is found.
- **Rendering.** It runs in the CPU worker pool, or on the main thread in short slices when there are no workers. The files of the last play are kept with its decoded samples, so a retry or another difficulty of the track does not render again.
- **Tempo.** With **Keep pitch**, the file is rendered at the play's tempo. With **Pitch follows tempo (LR2)** it plays at the play's rate, as a sample does.
- **Loudness normalization** measures it with the samples.
- **After the chart.** A file longer than the chart keeps sounding on the way to the result screen, for 30 seconds at most, as any long sound does.
- **Previews.** The select screen's preview of a chart without a preview file includes it. The PRACTICE bar auditions leave it out.

### Loudness normalization

**Options → Audio → Loudness normalization (next play)** (`PlaySessionOptions.loudnessNormalization`, off by default) plays each chart at one fixed gain that brings its AUTO play mix to −18 LUFS (ReplayGain 2.0), keeping the mix's true peak at −3 dBTP or lower and boosting by +12 dB at most. While the play loads, Be-Music renders the mix offline through the play's own audio path and measures it with its own BS.1770 meter. It keeps each chart's measurement, and the chart starts at the gain once it is settled. **Loudness offset (dB)** moves the target by −12 to +12 dB.

[Loudness normalization](./loudness-normalization.md) specifies the gain, the analysis mix, the meter, the kept measurements, the loading progress and the host API.

### Output latency compensation

The speakers play a sound some time after `AudioContext.currentTime` reaches it: the context's processing latency plus the device's output latency, a few milliseconds over a cable and often more than 100 ms over Bluetooth. The judge, the playfield and the BGM schedule all run on `currentTime`, so without compensation a note reaches the judgment line, and is judged on time, that long before its sound is heard.

**Options → Audio → Latency compensation (next play)** (`PlaySessionOptions.outputLatencyCompensation`) is **Off** by default. With **Auto**, the play measures the latency while it waits to start and runs the judge and playfield clocks that far behind `currentTime`:

- **Measurement** (`runtime/output-latency.ts`): every 23 ms until the play-start gate, the play reads how far `currentTime` runs ahead of the time the speakers play, from `AudioContext.getOutputTimestamp()`. Before the context has a timestamp, it uses `baseLatency + outputLatency`. It takes the median of the last 64 readings, held to 0–500 ms. A browser that reports neither gets no compensation.
- **Clocks**: the engine's audio session reports its output clock (`getClockState().outputSeconds`) that far behind `currentTime`, and the playfield draws on the same clock. Input stamps move with it, so a key pressed in time with the sound you hear is judged on time.
- **Sounds**: the sounds stay scheduled on `currentTime`. A sound the engine schedules for its clock's time `t` goes out at context time `t` and is heard when the clock reads `t`. The chart starts the latency later (`chartStartDelayMs`), so its first sounds are not scheduled in the past.
- **Holding**: the latency is read once, as the play starts, and holds for the play, so the notes never jump when the device's report changes. A changed device takes effect from the next play.
- **Reporting**: the play passes what it measured and applied to `PlaySessionOptions.onOutputLatency` (the host API's `on.outputLatency`) as it starts. It measures with compensation off too. Under the option, **Output latency (last play)** shows that value, and **Output latency (now)** shows the audio service's latency, read every 50 ms while the Options dialog is open (`createOutputLatencySampler` and `readOutputLatencySeconds` from `@be-music/player-browser/audio`). The live value is for display only: it never changes a running play.

What compensation cannot move: a keysound still sounds the latency after its key goes down, and the display's own latency (a frame or two) is not measured. **Off** keeps the clocks on `currentTime`.

The two settings trade one alignment for another. With latency L:

|                                               | Off (default) | Auto           |
| --------------------------------------------- | ------------- | -------------- |
| BGM against the playfield                     | L behind      | in time        |
| Your keysounds against the BGM                | in time       | L behind       |
| A key pressed in time with the sound you hear | judged L late | judged on time |

Neither LR2 nor beatoraja compensates the output latency: both play through low-latency native audio, and their players tune the rest with the judge timing. Be-Music follows them by default, so a player who plays to the playfield hears their keysounds in time with the BGM; a keysound that falls behind the BGM, even by 20–30 ms, pulls a strong player into pressing early. Auto suits playing by ear and long Bluetooth latencies. Replays record inputs on chart time after compensation, so re-judging a replay does not depend on the latency.

### BGA rendering

BGA events can reference still images and video.

- Every BGA rect (LR2 `#DST_BGA`, beatoraja `bga`, the built-in frames) stands for the 256x256 BMS canvas: a still image whose long edge is at most 256 px keeps its pixel size on it, centered horizontally and top-aligned over black, while larger images and videos fill the rect ([format compatibility](./format-compat-bms.md#217-bga)).
- The default family renders the same chart BGA layer stack as LR2 skins inside its built-in BGA frame.
- BMS rendering applies `#BGAxx` sub-regions, EXBMP still-image/opaque-video transparent-color keys, channel-scoped A1–A4 ARGB and input-bound A5 SWBGA. SWBGA includes keyed video crops and remapped NONSTOP resources, with selection/animation ending at the stage boundary and FIT-adjusted animation/movie clocks. See [BMS support](bms-spec.md).
- A chart's own video is loaded with the BGA (`chart/play-bga.ts`) and placed on the stack by `placeChartVideo`: a `#VIDEOFILE` on a plane under every image, a `#MOVIE` in the place of the still base image. For `#VIDEOf/s` and `#VIDEODLY`, `media/video-frame-rate.ts` finds the frame rate of the file; for `#VIDEOCOLORS`, the colour-key video path reduces each frame, on the GPU where WebGL2 is available and on the CPU elsewhere. [ADR 0073](./adr/0073-chart-video-headers.md) defines the behavior.
- bmson rendering uses `bga.bga_events`, `bga.layer_events`, and `bga.poor_events`; unlike BMS layer channels, bmson layer images preserve black pixels instead of treating black as transparent.
- A BGA video the browser can't play (`.wmv`, `.avi`, `.mpg`, …) is transcoded to H.264 with ffmpeg.wasm and its single-threaded `@ffmpeg/core`, and starts playing while the transcode is still running ([BGA video transcode](#bga-video-transcode)). The multithreaded core is not installed because its current 0.12.x build crashes in libx264. BGA video has no sound in any case.

### Recording and results

- The result screen opens after a short delay. Samples already playing ring out across the transition.
- With **Record every play** on, the player downloads an MP4 or WebM after each result. **Recorded result duration (s)** sets how long to record after the result entrance, including the fade to black. The default is 3 seconds. Set 0 to end the recording as soon as the entrance finishes. The live screen stays visible until the recording finishes. Native uses Synesthesia for the play and result while recording.
- See the [replay specification](./replay.md) for recording, downloads, and playback.

### Scoreboard submissions

Enable **Submit to Scoreboard** under Options → Scoreboard to submit completed manual plays. The setting defaults to off and takes effect at chart start, like replay auto-save. Sign in with a guest or regular account to submit.

**Submit when** controls which plays the browser sends. It also takes effect at chart start.

- **EX-SCORE improves (first play always)** is the default. It sends a play unless the Scoreboard is known to have one at least as good: for each account, chart, ruleset played under and ranking (without assists, with assists, unranked), the browser records the best EX-SCORE the Scoreboard has accepted, and a better play still waiting to be sent counts too. The local best does not count, because the Scoreboard may never have received it: it may date from before the player signed in or turned submissions on. Where nothing is recorded, such as in another browser, the play is sent; one the Scoreboard did not need does no harm.
- **Always** sends every eligible play.

Course runs bypass this filter because they rank on more than EX-SCORE and produce few requests. The filter (`shouldSubmitPlay` in `scoreboard-submit-rule.ts`, with the bests kept by `scoreboard-outbox.ts`) controls submissions. The Scoreboard decides how to list and rank each play. The status line reports when the browser skips submission.

When the result scene mounts, the browser rebuilds the fingerprint documents from the chart and checks them against the replay. If the server requests the chart document, the browser includes it when resending. The rank appears in the status line. [Scoreboard specification](./scoreboard.md)

The browser writes each play or course run to IndexedDB (`be-music-scoreboard-outbox`, `scoreboard-outbox.ts`) before it sends it, and removes it once the Scoreboard has accepted it or refused it for good. A play stays there when the connection fails, when the session has ended, or when the Scoreboard answers `429` or a `5xx`; the status line then says that it was kept.

Only a refusal that says what the play is removes it for good (`REFUSED_FOR_GOOD`): an auto play or a two-player play, a play without fingerprints, a course replay that is no course run, a play another account sent, or one that is too large. Any other refusal can come from the versions of the two sides, since the page may be older or newer than the Scoreboard, for example while one of them is being deployed. Such a play stays for 30 days after the first refusal. It is sent again after an hour, then at growing intervals of up to a day, when kept plays are sent anyway; it neither delays the other plays nor counts as a better play for **Submit when**. After 30 days it is sent once more, and if it is refused again it is removed and the status line says why.

Kept plays are sent, the oldest first:

- when the browser comes online, a play ends, or the page opens with the player signed in, and after a wait that starts at one minute and doubles up to 16 minutes;
- never during a play, and not while **Submit to Scoreboard** is off;
- once, even with several tabs open: a tab that sends a play holds a Web Lock for it. If an answer was lost, the play is sent again and the Scoreboard recognises it;
- only for the account that made them. A page opened offline cannot tell whose it is, so its plays go to the account that is signed in once the player is online.

The deployed Worker forwards `/api/*` to the Scoreboard Worker through a Service Binding, except the player settings and library preferences, which it serves itself. With `pnpm player:web`, start the local Scoreboard with `pnpm --filter @be-music/app-scoreboard run dev` or set `SCOREBOARD_DEV_ORIGIN` to choose the proxy destination.

To keep a guest account, choose **Keep this account** in Options → Scoreboard and register a passkey or link Google or Discord. The Scoreboard then lists the plays under the account’s handle. **Sign in** opens Accounts and moves the guest plays to the account you sign into, those still waiting in this browser included. The guest’s favourites, library lists and recent plays are added to the account’s; the account’s options stay, and the guest’s are used only if it has none ([ADR 0066](./adr/0066-library-owner.md#a-guest-merged-into-an-account)).

### BGA video transcode

When the browser can't decode a BGA video, `loadVideoTexture` transcodes it to H.264 and plays the result in the same `<video>` / Pixi `VideoSource` path as a native video. With the host's workers installed (`configureBGAVideoWorkers` from `./compute`, whose entries call `runBGAVideoDecodeWorker()` / `runBGAVideoEncodeWorker()`) and Media Source Extensions in the browser, the transcode streams: the video plays fragmented MP4 through a `MediaSource` (`ManagedMediaSource` where there is one, as on iPhone) as the fragments come, so the BGA is ready as soon as its first frame is.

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
- An LR2 skin's videos take the same path. The decide screen lasts a few seconds, too short to wait for the select screen's videos, so its own are transcoded in a third slot while the select screen shows (`prepareLR2DecideVideos`).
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
- `openPlayGraph(chart, mode, busOptions, { owner, outputBuffer, isPaused })` opens a play's own context (`interactive`, or the smallest buffer with `outputBuffer: 'small'`) and audio bus with `#VOLWAV` applied, and an analyzer on the bus output. `close({ delayMs, beforeClose })` ends it once the tail has rung out. The play follows this context's clock, so the graph keeps the context running: one the browser refuses to start or stops later (a phone call, another app or a changed output device) is resumed at once, or else when the page comes back to the front or at the player's next key, touch or click. `isPaused` says when the play is paused, and its context is then left alone.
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
