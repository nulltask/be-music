---
'@be-music/skin-lr2': minor
---

LR2 themes load faster and hold far less memory, above all a theme packed in `.dxa` archives, such as LITONE4: its files are unpacked when a scene reads them, not all of them up front.

`openDxaArchive` lists the files of an archive as `DxaArchivedFile`s without unpacking them, and `openDxaArchivesAsFlatFiles` replaces `extractDxaArchivesAsFlatFiles`. An entry of `LR2Skin.files` can be such a file, which `readLR2FileBytes` reads. A damaged archive does not stall the load or stop it with an error.

Less work is repeated for every kind of theme:

- DDS and 32-bit TGA sheets decode several times as fast.
- The type in the `#INFORMATION` row of each `.lr2skin` is read once per theme, instead of once for every skin the loader looks for.
- The play skins of one theme share the search for the files of a `#CUSTOMFILE`, and an image path with a `*` in its file name looks through its own folder instead of every file of the theme.
- The CSV files of a skin are split into rows faster, and a `.lr2font` is read without the megabytes of temporary strings that delayed the start of a song.
