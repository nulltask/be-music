[Japanese version](./README.ja.md)

# @be-music/audio-synth

Render the synthesizer sound definitions of a KaleidBeat `.bmd` chart, or a MIDI file, to stereo PCM with a SoundFont. The package is runtime-neutral: it runs in a browser and in Node, and a render depends only on its arguments.

```ts
import { loadSoundBank, renderBMDSound } from '@be-music/audio-synth';
import { parseBMDSoundDefinition } from '@be-music/chart-model';

const soundBank = await loadSoundBank(fontBytes); // SF2, SF3 or SFe
const definition = parseBMDSoundDefinition('P0 N60 V100 G48');
if (definition !== undefined) {
  const sound = renderBMDSound(definition, { soundBank, sampleRate: 44100, bpm: 120 });
  // sound.left, sound.right: Float32Array; sound.sampleRate
}
```

- `loadSoundBank(bytes)` reads a SoundFont. Load a font once and reuse it: it holds tens of megabytes.
- `renderBMDSound(definition, options)` renders one definition, from the key press to the end of its release. `bpm` is the BPM where the sound's object is placed; it sets the length of a gate and of the curves.
- `renderMIDIFile(bytes, options)` renders a whole MIDI file at its own tempo, or `rate` times as fast with its pitch unchanged. It yields to the host through `yieldToHost`, and stops at 15 minutes (`MIDI_FILE_MAX_SECONDS`).
- `bmdTickSeconds(bpm)` and `curveValueAt(points, tick)` are the helpers behind it. A tick is 1/192 of a whole note (`BMD_TICKS_PER_WHOLE_NOTE`).
- `DEFAULT_SOUND_FONT` describes the font Be-Music plays with when a chart brings none: its file name, where the Player serves it, and the release it is built from. `@be-music/audio-synth/default-sound-font` exports it without the synthesizer.

`planBMDSynthesis` in `@be-music/chart-model` lists the renders a chart needs, and `synthesizeChartBMDSounds` in `@be-music/audio-sample` runs them in Node, where `renderChartMIDIFile` renders a chart's `#MIDIFILE` ([ADR 0069](../../docs/adr/0069-midi-file-background-sound.md)). [KaleidBeat extensions](../../docs/research/kaleidbeat-extensions.md#bmd-synthesis) says what each letter of a definition does, and [ADR 0057](../../docs/adr/0057-bmd-synthesis.md) records the design.

## Default SoundFont

The default font is GeneralUser GS 2.0.3 by S. Christian Collins, rewritten as an SFe bank with Ogg Vorbis samples. It is not part of this package or of the repository; the deploy workflow builds it and uploads it to the Player's R2 bucket. To build it by hand, with `ffmpeg` on the `PATH`:

```bash
node --conditions=source packages/audio-synth/scripts/build-soundfont.ts --input GeneralUser-GS.sf2 --output GeneralUser-GS-2.0.3-vorbis-q5.sfe
```

The script accepts only the pinned release (`DEFAULT_SOUND_FONT.source`). The font's licence is in [`licenses/GeneralUser-GS.txt`](./licenses/GeneralUser-GS.txt).

## Synthesizer

The package synthesizes with [`spessasynth_core`](https://github.com/spessasus/spessasynth_core) (Apache-2.0), pinned to one version because another may render other samples.
