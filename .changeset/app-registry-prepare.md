---
'@be-music/app-registry': minor
---

Prepare scanned drafts and try them privately: the preparation stores every file as a content-addressed blob, gathers the small assets (1 MiB or less each) into bundles of up to 8 MiB so a play fetches a few bundles instead of a file per keysound, writes a manifest v0 with a `native-original` or pass-through `native-web` profile, and moves the draft to READY. A bundled file is kept only in its bundle, and individual downloads, repeat uploads and ZIPs read its byte range. The staged copies of the uploaded files are deleted as soon as the preparation has stored them.

When the rights allow derivatives, the preparation also converts the files in Containers for two profiles, and leaves a file FFmpeg cannot read, or whose result is no smaller, as it is:

- `native-web-opus`, for browsers: lossless sounds (WAV, FLAC) of 50 ms or longer as Ogg Opus and BMP images as lossless WebP. A stereo sound gets 96 kbit/s and a mono sound 48 kbit/s (`web-opus-2`); 96 kbit/s is the lower end of Xiph's recommendation for stored music. BGA videos no browser plays (MPEG-1/2, AVI, WMV) become VP9 in WebM, so a play does not transcode them in the browser; where a video was uploaded in several formats (`bga.mpg` beside `bga.mp4`), the one of the largest frame is converted. A separate video Container streams the videos from and to storage, and they are delivered under the paths the charts resolve to.
- `native-web`, a smaller download that LR2, beatoraja and browsers read: the same sounds as Ogg Vorbis, the images as PNG and the videos as uploaded.

`POST /v0/drafts/:id/previews` returns a signed preview link that expires after an hour or once the draft changes. It serves the manifest and its files to Be-Music Play, which the "Try in Be-Music Play" button on the draft page opens, and it names no other site: Bemuse opens a release once it is published.

MPEG videos, `.m1v` and `.m2v` included, are delivered as `video/mpeg`.
