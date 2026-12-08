---
'@be-music/app-registry': minor
---

Prepare scanned drafts and try them privately: the preparation stores every file as a content-addressed blob, gathers the small assets (1 MiB or less each) into bundles of up to 8 MiB so a play fetches a few bundles instead of a file per keysound, writes a manifest v1 with a `native-original` or pass-through `native-web` profile, and moves the draft to READY. When the rights allow derivatives, it also converts lossless sounds (WAV, FLAC) to Ogg Opus and BMP images to PNG in the conversion Container and lists a `native-web-opus` profile first, followed by a profile without loss for browsers that do not decode Ogg Opus; a sound under 50 ms, a file FFmpeg cannot read and a result that is no smaller stay as they are. A signed preview link that expires after an hour serves the manifest and its files to Be-Music Play, and the draft page gains Prepare and "Try in Be-Music Play" buttons.
