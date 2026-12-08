---
'@be-music/player-browser': minor
---

Now Loading follows downloads: a deferred file may say how many bytes opening it downloads (`DeferredDroppedFile`'s `remoteSize`), whoever fetches such files counts the bytes that arrive on `remoteDownloads`, and the sample and BGA loads report half of their progress from those bytes (`followRemoteLoad`, `remoteBytesOf`, `createRemoteDownloads`). The progress no longer stands still while a bundle of keysounds or a large video is on its way. A play that downloads its BGA shares the progress by what the samples and the BGA each download, so a large video no longer waits near 70 %.
