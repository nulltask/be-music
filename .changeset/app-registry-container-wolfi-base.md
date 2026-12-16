---
'@be-music/app-registry': patch
---

The conversion Container is built on Chainguard's wolfi-base instead of Debian bookworm-slim, pulled from cgr.dev. Deploys no longer fail when Docker Hub rate-limits the runner's anonymous pulls, and the image is about 17% smaller (309 MB unpacked, from 371 MB), so a cold Container starts sooner. FFmpeg, Node and the SoundFont compressor are the same binaries and write byte-identical output, so recipe IDs and stored conversions stay valid.
