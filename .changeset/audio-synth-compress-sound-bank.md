---
'@be-music/audio-synth': minor
---

Add `compressSoundBank`, which rewrites a SoundFont as an SFe bank of Ogg Vorbis samples the way the default font is built, keeping samples that are already compressed, and `soundFontVorbisFFmpegArgs`, the FFmpeg arguments of that recipe. The Node-only subpath `@be-music/audio-synth/ffmpeg` adds `ffmpegVorbisSampleEncoder` and `compressSoundBankWithFFmpeg`, which run them with FFmpeg's libvorbis.
