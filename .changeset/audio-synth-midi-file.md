---
'@be-music/audio-synth': minor
---

Add `renderMIDIFile`, which renders a whole MIDI file to stereo PCM with a SoundFont, at its own tempo or `rate` times as fast with its pitch unchanged. It yields to the host while it works and stops at 15 minutes (`MIDI_FILE_MAX_SECONDS`). The new subpath `@be-music/audio-synth/default-sound-font` exports `DEFAULT_SOUND_FONT` without loading the synthesizer.
