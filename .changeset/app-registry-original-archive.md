---
'@be-music/app-registry': minor
---

A Release that allows downloading the original files offers them as one ZIP (`distributions.originalArchive`), which is downloaded under the track's name and which the track page links with its size. Where derivatives are allowed too, the track page also offers a compact version (`distributions.compactArchive`): the same files, with the sounds and BMP images the download profile converted replaced by its Ogg Vorbis and PNG files, which LR2 and beatoraja find under the names the charts give. The public release details (`GET /v0/releases/:id`) list both downloads.

The preparation stores a small index of each ZIP instead of a second copy of the files, and the ZIP is made from the files' blobs as it is downloaded, with byte ranges and a fixed SHA-256. Each entry carries its file's last-modified time, in the DOS fields and an extended timestamp.
