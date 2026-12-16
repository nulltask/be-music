---
'@be-music/audio-synth': minor
---

Add `compressSoundBank`, which rewrites a SoundFont as an SFe bank of Ogg Vorbis samples the way the default font is built, keeping samples that are already compressed; given the sound definitions to `keep`, it first removes the presets, zones and samples none of them plays, so the trimmed bank plays them as the whole one did. It also adds `soundFontVorbisFFmpegArgs`, the FFmpeg arguments of that recipe. The Node-only subpath `@be-music/audio-synth/ffmpeg` adds `ffmpegVorbisSampleEncoder` and `compressSoundBankWithFFmpeg`, which run them with FFmpeg's libvorbis.
