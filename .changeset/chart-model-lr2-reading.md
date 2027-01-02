---
'@be-music/chart-model': patch
---

Play a chart that uses every channel from `11` to `19` as 7 KEY with a FREE ZONE, as LR2 and beatoraja do. Be-Music took it for 9 KEY, so one sound on channel 17 was enough to change the key mode of a 7 KEY chart. A 9 KEY chart in that layout needs the `.pms` extension or `#PLAYER 3`. The fingerprints of these charts change.

Read a character that is no hexadecimal digit in a channel `03` object as `0`, as LR2 does: `1G` is BPM 16, not BPM 1. The fingerprints of charts with such an object change too.

Play the objects on `18`, `19`, `16` and `17` of a `.pms` chart that also uses `22` to `25` on keys 6 to 9, as LR2 does. They had lanes of their own beyond the nine keys, so a nine-button controller could not play them. The fingerprints of these charts change.

Keep a note that shares its position with an `#LNOBJ` object of a later line, as LR2 and beatoraja do. The `#LNOBJ` object took the note's place and made a long note of the note before. On an earlier line it now ends the note before, and the note there is under that long note. The fingerprints of these charts change.
