---
'@be-music/app-registry': minor
---

A Release that allows downloading the original files now offers them as one ZIP: the preparation packs every uploaded file into `distributions.originalArchive`, the content host serves it as a download named after the track, and the track page shows a button to download it with its size. Before, allowing the download only gave each file its own URL in the manifest, and nothing on the pages led to them. Releases published before this change get their ZIP from the Cron sweep, one at a time; their manifests stay as they were. Where the derivatives may be made too, the track page also offers a compact version (`distributions.compactArchive`): the same files, with the sounds and BMP images the download profile converted replaced by its Ogg Vorbis and PNG files, which LR2 and beatoraja find under the names the charts give.
