---
'@be-music/skin-lr2': minor
---

A theme packed in `.dxa` archives loads faster and holds far less memory: its files are unpacked when a scene reads them, not all of them up front. Loading LITONE4 takes a third of the time, and the player then holds 590 MB instead of 2.2 GB.

`openDxaArchive` lists the files of an archive as `DxaArchivedFile`s without unpacking them, and `openDxaArchivesAsFlatFiles` replaces `extractDxaArchivesAsFlatFiles`. An entry of `LR2Skin.files` can now be such a file, which `readLR2FileBytes` reads.

DDS and 32-bit TGA sheets decode several times as fast. A damaged archive no longer stalls the load or stops it with an error.

The play skins of one theme share the search for the files of a `#CUSTOMFILE`, and the CSV files of a skin are split into rows faster: a theme with many of both, such as LITONE5, loads in about 60% of the time.
