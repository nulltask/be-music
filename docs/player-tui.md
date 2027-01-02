[Japanese version](./player-tui.ja.md)

# Terminal player implementation notes

This document summarizes the terminal frontend implemented by `@be-music/player-terminal` and the `bms-player` CLI.
Shared playback semantics such as timing, notes, judgment, score, gauge, and BGA cues are defined in [Player implementation specifications](./player-spec.md).
Browser-specific PixiJS and WebAudio behavior is documented in [Browser player implementation notes](./player-browser.md).

<details>
<summary>Table of contents</summary>

- [Runtime boundary](#runtime-boundary)
- [Entry flow](#entry-flow)
- [Music Select](#music-select)
- [Preview playback](#preview-playback)
- [Input model](#input-model)
- [TUI rendering](#tui-rendering)
- [BGA and terminal images](#bga-and-terminal-images)
- [Loading screen](#loading-screen)
- [Configuration and logs](#configuration-and-logs)
- [Compatibility boundary](#compatibility-boundary)

</details>

## Runtime boundary

`@be-music/player-terminal` is a Node frontend around the shared `@be-music/player-engine` engine.
The CLI runner parses chart files, manages directory selection, renders loading/result screens, and starts one gameplay session.
Gameplay itself runs in a worker thread that calls `autoPlay()` or `manualPlay()` from `@be-music/player-engine`.
The UI worker imports only `@be-music/player-engine/signals` and `@be-music/player-engine/display`, so it does not load the play loop or the audio renderer.

The main thread owns terminal input and coordinates two worker-side surfaces and its own input runtime:

- `node-gameplay-worker.ts` runs the shared engine and forwards load progress, logs, frame patches, input requests, and final `PlayerSummary` values.
- `node-ui-worker.ts` owns the terminal renderer and receives compact frame patches, UI commands, pause state, high-speed changes, and judge/combo state.
- `node-input-runtime.ts` captures raw keyboard input on the main thread and forwards normalized input commands to the gameplay worker.

```mermaid
flowchart LR
  term(["terminal"])
  subgraph main["main thread"]
    runner["CLI runner"]
    input["node-input-runtime"]
  end
  gw["gameplay worker<br/>autoPlay / manualPlay"]
  uw["UI worker<br/>terminal renderer"]
  term -->|"raw keys"| input
  input -->|"input commands"| gw
  runner -->|"start a play"| gw
  gw -->|"progress, logs,<br/>PlayerSummary"| runner
  gw -->|"frame patches,<br/>UI commands"| uw
  uw -->|"draws"| term
```

The player uses text output when the terminal lacks TTY support or the TUI cannot start.
Passing `--no-tui` also disables the TUI path; in that mode the effective play mode is `AUTO`.

## Entry flow

When the input path is a single chart, the CLI parses that chart, prepares the loading screen, runs gameplay, and then shows a result screen.
The result screen can replay the chart (`r`), as in directory mode.

When the input path is a directory, the CLI recursively discovers `.bms`, `.bme`, `.bml`, `.pms`, MacBeat `.mbm`, KaleidBeat `.bmc` and `.bmd`, `.bmson`, `.n2s` (Nanasi Groove 2), and LRX `.lrs` files.
It builds a Music Select list, then moves through a small state machine:

- `select`: browse charts, filter difficulty, change play mode, change high-speed, or choose the random entry.
- `play`: run one chart with the selected play mode and high-speed.
- `result`: show the last play result and accept replay, return-to-select, or exit.
- `exit`: finish with the appropriate process exit code.

```mermaid
stateDiagram-v2
  [*] --> select
  select --> play: chart picked
  select --> exit: Esc / Ctrl+C
  play --> result: play ends / Esc
  play --> play: restart
  play --> select: Esc while loading
  play --> exit: Ctrl+C
  result --> play: replay (r)
  result --> select: Enter / Esc
  result --> exit: Ctrl+C
  exit --> [*]
```

`Esc` during gameplay ends the play and shows its result; `Esc` on the loading screen returns to Music Select.
`Ctrl+C` exits with code `130`.
Restart creates a fresh playback run and redraws control-flow random branches.

## Music Select

Music Select shows chart metadata, chart rows, play mode, high-speed, difficulty filter, audio backend state, and an optional banner.
Chart rows are grouped by directory and sorted by `PLAYER`, `DIFFICULTY`, `PLAYLEVEL`, file label, and relative path.
The first row is a random-entry pseudo chart.

The chart summary builder reads each chart through the parser, resolves BMS control flow with a deterministic random value for metadata extraction, and computes note count, displayed player/rank/play level, BPM range, banner path, and preview identity.
Metadata extraction failures do not remove the chart from the list; missing fields display as blanks.

The summary cache lives at `~/.be-music/chart-selection-cache.json`.
Each entry is keyed by a SHA-256 content hash of the chart body and verified with a cache hash that includes the derived metadata.
The player skips reparsing while those hashes match.

## Preview playback

The selection screen starts preview playback after a short settle delay so fast cursor movement does not spawn unnecessary render work.
`#PREVIEW` takes priority, and `#PATH_WAV` is considered when resolving a relative preview path.
If no preview file is available, the controller renders a fallback preview from the chart's first sample trigger.

Preview audio uses the Node audio sink and loops rendered PCM.
The controller keeps a small in-memory preview cache and continues playback when the next focused chart resolves to the same preview file or fallback signature.

## Input model

The input runtime normalizes keyboard input into token strings before the shared engine sees it.
On non-Windows terminals, it opts into the Kitty keyboard protocol by default so left/right modifier keys can be distinguished.
On Windows, it opts into the Win32 terminal input mode.
Set `BE_MUSIC_KEYBOARD_PROTOCOLS=kitty`, `win32`, or a comma-separated combination to override protocol opt-in.
Once the terminal has answered the opt-in with a key event in that protocol, every later play of the process declares that its keys report their releases (`PlayerInputRuntime.reportsKeyReleases`), so the engine judges the play as key-state input from its first key.
Before that, the engine infers when each key came up until the first `kitty-state` command arrives ([Input without key releases](./replay.md#input-without-key-releases)).

Important command mappings:

- `Space`: pause or resume.
- `Esc`: interrupt the current play and return a summary.
- `Ctrl+C`: interrupt with exit code `130`.
- Restart key input: raise a `restart` interruption and rerun the chart.
- `Alt`/`Option` plus an odd lane input: decrease high-speed by `0.5`.
- `Alt`/`Option` plus an even lane input: increase high-speed by `0.5`.

Manual lane input is timestamped with wall-clock milliseconds before crossing the worker boundary.
The engine converts that timestamp back to the playback clock so a key press that lands between UI frames still judges at its physical timing.

## TUI rendering

The TUI displays song metadata, mode, BPM/SCROLL/STOP status, progress, current measure, judgment window, high-speed, score counters, FAST/SLOW, lane body, judge/combo state, input labels, groove gauge, BGA, and optional audio debug lines.
The default target refresh rate is `60fps`; `--tui-fps <value>` accepts any positive value.
The play and result screens show `SCORE` out of the maximum of the judge ruleset in use. A ruleset whose [score](./player-judgment.md#score) is the EX-SCORE shows only that.

The UI worker receives compact frame patches instead of full frame payloads whenever possible.
It also tracks terminal resize events, pause state, high-speed changes, judge/combo updates, and deferred UI command flushing.

The renderer draws long-note heads and tails above their bodies, and mines below both. A note the player has not hit waits on the judge line until it is judged a miss, as in LR2; a chart with `#SCROLL` / `#SPEED` follows beatoraja, where a note goes at its beat ([Note drawing](./format-compat-bms.md#218-note-drawing)). The playback progress indicator outside the lanes highlights the row closest to the current position.

## BGA and terminal images

The terminal BGA renderer uses the shared BGA timeline helper and supports base, layer, layer2, and POOR tracks.
It loads BMP, PNG, JPEG, and supported video frames, then composites the active frame into ANSI color blocks or a Kitty graphics image.
BMS layer channels treat black pixels as transparent; bmson layer images preserve black pixels as image data.
A chart's `#VIDEOFILE` repeats under every image, and its `#MOVIE` plays once in the place of the still base images ([ADR 0073](./adr/0073-chart-video-headers.md)).
Video codecs are handled by the bundled LibAV decoder, including H.264, HEVC and VP9/WebM; an unavailable decoder or unsupported pixel layout leaves the asset unavailable. The first-frame loading pass stops after one converted frame, including delayed frames flushed at end of file.

`#BANNER` and bmson `info.banner_image` are shown in Music Select when the terminal has enough space.

Kitty graphics is enabled by default on capable terminals.
Use `--no-kitty-graphics` to force ANSI rendering.
Video BGA decodes progressively by default; `--no-video-bga-streaming` restores the older full-predecode behavior.
A play lasts until its last BGA cue at least, but does not wait for a video still running at the end, as in the browser player.

## Loading screen

During loading after song selection, the CLI draws a progress bar and current steps to standard output.
At this time, if `metadata.stageFile` exists and the image can be resolved, the image will be converted to ANSI and drawn across the terminal, and the loading text will be overlaid on top of it.

The loading statement displays the high-level `Step` as well as the separate states of `Sound` and `Visual`.
The audio and graphics loads proceed in parallel, so you can tell on the screen which one you're waiting on.
The detail of each line also displays the name of the file currently being processed and the number of items, such as `3/24`, if necessary.

The display size of `#STAGEFILE` is used up to the current terminal size.
When drawing, the image is enlarged using the equivalent of `cover` to cover the entire terminal while maintaining the image's aspect ratio. If it does not match the terminal ratio, crop a part based on the center.
The loading text is overlaid on top of it, and the background color of each character cell uses the corresponding `STAGEFILE` pixel color. The font color is chosen to have a higher contrast ratio with the background, so it can be either white or black.

The loading screen uses text only if `#STAGEFILE` is absent, the image is missing, the format is unsupported, or decoding fails.
`#STAGEFILE` is only for loading and does not refer to the BGA renderer during gameplay. The viewport remains a black background while the first base BGA cue is not yet enabled.
If `--kitty-graphics` is enabled and the device supports it, `#STAGEFILE` will be displayed as an image overlay using the Kitty graphics protocol. Kitty graphics is enabled by default; with `--no-kitty-graphics` or on an unsupported terminal, ANSI display is used.

## Configuration and logs

The CLI persists player settings in `~/.be-music/player.json`.
The file stores:

- play mode: `manual`, `auto-scratch`, or `auto`;
- high-speed, normalized through the shared `0.5` to `10.0` range;
- last selected chart file by directory;
- last Music Select focus key by directory.

Command-line play-mode and high-speed flags override persisted values for the current run.

An option `bms-player` does not know, a value an option does not take, and a second path are errors: the player prints the reason and exits with code 1 instead of playing with other settings than asked.
A value can also follow an equals sign (`--gauge=HARD`), and after `--` a path may start with a hyphen.
`--judge-window` and `--audio-offset-ms` of earlier versions are accepted with a warning and have no effect.

Structured logs default to `~/.be-music/logs/player.ndjson`.
Use `--log-file <path>` to write them elsewhere.

## Compatibility boundary

The terminal player does not load LR2 or beatoraja skin files.
It renders its own TUI and uses shared engine semantics for notes, scoring, gauge, input, timing, BGA cues, and result summaries.

The compat ruleset and the gauge are selectable: `--ruleset <lr2|beatoraja|dx|plugout>` (default `lr2`) and
`--gauge <GROOVE|EASY|HARD|DEATH|DEATH-CORRECTED>` (default `GROOVE`). `--gauge <source>:<NAME>` picks a gauge of another
source, whatever ruleset judges (`lr2:HARD`, `beatoraja:EX-HARD`). See [judgment and gauges](./player-judgment.md) for what each
ruleset governs. A survival gauge that empties ends the play there; `--no-end-on-failure` keeps judging to the end
(`PlayerOptions.endOnFailure: false`), for practice.

`--opening-measure <lr2|off>` (default `lr2`) decides whether a chart with a note at its very start plays one measure later
([Note at measure 0](./play-options-modifiers.md#note-at-measure-0)).

Independent 2P gauge variants and LR2/beatoraja skin option panels are browser-side concerns.
