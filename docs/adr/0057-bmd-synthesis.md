[日本語版](./0057-bmd-synthesis.ja.md)

# Render `.bmd` sounds to PCM before play, with a default SoundFont served from R2

## Context

A KaleidBeat `.bmd` chart can ship no audio files. A `#WAVxx` line may describe one synthesizer note instead: a program or a drum, a note number, a velocity, a gate length in 1/192 of a whole note, and curves for the pan, the pitch bend and the volume. KaleidBeat plays these through a SoundFont and ships GeneralUser GS 2.0.3 as its own, a 32.3 MB file. The chart may name another font with `#SOUNDFONT`. See [KaleidBeat extensions](../research/kaleidbeat-extensions.md#bmd-synthesis).

Be-Music read these charts and played them silent. Three players have to sound them: the browser player, the terminal player and the offline audio renderer. All three play a chart as decoded samples triggered by its events, and the engine's judge core, the replays and the fingerprints know nothing about audio.

## Decision

**Render every definition to PCM when the chart loads, and play the result as a sample.**

- `planBMDSynthesis` (`@be-music/chart-model`) lists what a chart needs: one render for each definition and, when the definition has a gate, for each length the gate lasts; a definition with curves and no gate gets one for each BPM it is played at. A gate lasts from its object to the point its ticks end on the chart's timeline, which is the BPM where the object is placed, as the manual says, unless the tempo changes within the gate.
- `renderBMDSound` (`@be-music/audio-synth`) renders one of them to stereo PCM. The package is runtime-neutral, and a render depends only on its arguments.
- Each player looks an event's rendered sound up before the decoded sample of its `#WAV` slot. A retrigger cuts the sound before it in the same voice, the slot and the gate's length (`voiceByEvent`), rather than in the whole slot. Nothing else in the play changes: the judge core, the replay and the fingerprint are the same as for a chart of audio files.

```mermaid
flowchart TD
  chart[".bmd chart"] --> plan["planBMDSynthesis<br/>one render per definition and gate length"]
  own["#SOUNDFONT file<br/>in the chart folder"] --> bank[Sound bank]
  local["--soundfont<br/>(Node players)"] --> bank
  default["Default font<br/>from R2, cached"] --> bank
  plan --> render[renderBMDSound]
  bank --> render
  render --> pcm[PCM by event]
  pcm --> browser[Browser player]
  pcm --> terminal[Terminal player]
  pcm --> offline[Offline renderer]
```

**Synthesize with `spessasynth_core`.** It is a SoundFont synthesizer in TypeScript under Apache-2.0 that runs in a browser and in Node without Web Audio, and it reads SF2, SF3 and SFe. The version is pinned (4.4.16), because another version may render other samples.

**Use GeneralUser GS 2.0.3 as the default font, and serve it compressed from R2.**

- It is the font KaleidBeat ships, so a chart written against KaleidBeat's default gets the instruments its author heard. Its licence allows use in software and repackaging.
- The served file is an SFe bank whose samples are Ogg Vorbis at quality 5, encoded by FFmpeg's libvorbis: about 8.5 MB. `compressSoundBank` of `@be-music/audio-synth` makes it, and the Registry compresses the font a chart names with the same function and quality, after removing the presets and samples none of its charts' sounds plays.
- The deploy workflow builds it from the author's repository at a pinned commit, checks the SHA-256 of the download, and uploads it to the Player's R2 bucket, only when the bucket lacks this build, as the ffmpeg core is synced. `cf:r2:push:soundfont` does the same by hand.
- The downloaded release is kept in the Actions cache under its SHA-256 (and in the cache folder of a machine that builds by hand), so a build does not download it from the author's repository again.
- The font is not committed to git. Its licence text is (`packages/audio-synth/licenses/GeneralUser-GS.txt`), and the Help's Acknowledgements list shows it.
- The file is named after its recipe (`GeneralUser-GS-2.0.3-vorbis-q5.sfe`). The Worker serves it at `/soundfont/` as immutable, and a new recipe is a new file.
- The browser fetches it when a play needs it, and the service worker keeps it. The Node players download it into the user's cache folder on first use.

**A chart's own font replaces the default.** The file `#SOUNDFONT` names is used when it is in the chart folder.

## Consequences

- A `.bmd` chart loads slower than its size suggests: each render takes a few milliseconds, and a chart that plays one gated sound under many BPMs renders it once for each length its gate lasts.
- The first `.bmd` play downloads the font. Without a network and without a cached copy, the synthesized sounds stay silent and the players log a warning.
- The sound is close to KaleidBeat's, not equal to it: another synthesizer, lossy samples, and an output level the manual does not define.
- A sound is fixed once rendered. A live tempo change with **Pitch follows tempo** plays it faster or slower, as it does a sample. With **Keep pitch** the browser renders at the changed tempo instead of stretching.
- The vibrato curve (`M`) is not rendered: the manual limits it to the Windows synthesizer.
- A deploy needs FFmpeg and write access to the Player's R2 bucket. The upload step may fail without failing the deploy; the Player then keeps serving the file it has.
- The Vorbis streams differ between FFmpeg versions, so the served file is identified by its recipe, not by a hash.

## Considered options

- **A live synthesizer in an audio worklet.** It could follow a tempo change, but it would be a second audio path next to the samples, with its own latency, loudness and tail handling, and the offline renderer and the terminal player would still need the PCM path.
- **A SoundFont synthesizer of our own.** Full control over the output, at the cost of writing and maintaining the generators, modulators, envelopes and filters of SF2.
- **The font in the repository or in an npm package.** Every clone and install would carry tens of megabytes that only `.bmd` charts use.
- **The original SF2 from R2.** No build step, but every player would download 32.3 MB.
- **SF3.** It holds the same Vorbis samples. SFe is the specification that defines compressed samples, so the build writes that.
- **Fetching the font from the author's repository at run time.** No hosting, but the players would depend on a third-party address, and the licence asks not to link to the author's download files.
