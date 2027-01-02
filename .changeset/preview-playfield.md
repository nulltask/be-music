---
'@be-music/player-ui': minor
---

The playfield component and `resolvePlayfieldParts` support a preview mode with lane dividers and a note-height judge line behind notes. In 9 KEY, the note stripe aligns with the center of the line.

Preview BGA and chart details adapt to available space. The segmented gauge marks the clear threshold and keeps the native meter accessible. Use `PREVIEW_WIDE_RATIO` to switch skin layouts at the same aspect ratio as the HUD.

Pass `sections` to `be-music-preview-select` or the playback controls’ playlist to group charts under sticky headings. Rows omit titles and artists that match the `BeMusicPreviewSection` heading.
