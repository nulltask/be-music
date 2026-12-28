[Japanese version](./README.ja.md)

# @be-music/audio-sample

Resolve a chart sample path, decode the audio and resample it to stereo PCM. Use `renderSingleSample` for a single keysound or `createSampleLoader` to reuse decoded samples across one chart render. File lookups use the chart directory, its `#PATH_WAV` prefix and the codec fallback order.

## Synthesized sounds of `.bmd` charts

`synthesizeChartBMDSounds(resolved, options)` renders the synthesizer sounds of a KaleidBeat `.bmd` chart with [`@be-music/audio-synth`](../audio-synth/README.md) and returns them by event; it returns `undefined` for a chart that has none. It takes the font from the chart's `#SOUNDFONT` file in `baseDir`, then from `soundFontPath`, then from the default font.

`renderChartMIDIFile(chart, options)` renders the MIDI file a chart names with `#MIDIFILE`, with a font found the same way. It returns `undefined` for a chart that names none, and warns when the file or a font cannot be loaded ([ADR 0069](../../docs/adr/0069-midi-file-background-sound.md)).

`loadDefaultSoundFontBytes()` reads the default font from the user's cache folder (`resolveBeMusicCacheDir()`: `~/Library/Caches/be-music`, `%LOCALAPPDATA%\be-music\Cache` or `$XDG_CACHE_HOME/be-music`) and downloads it there on first use. `BE_MUSIC_SOUNDFONT` names a local file to use instead, and `BE_MUSIC_SOUNDFONT_URL` another address to download from.
