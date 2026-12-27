---
'@be-music/player-browser': patch
---

Show a chart's long notes, note kinds, length and last note on beatoraja skins as the chart plays. They were read off the channel numbers alone:

- A chart that writes its long notes with `#LNOBJ`, and any bmson chart, was shown as one without long notes, and the starts of its long notes counted as taps.
- Key 6 of a BME-type 9 KEY or a 24 KEY chart counted as a scratch and the 24 KEY wheel as keys, and the end-of-notes timers took the nine keys of a 9 KEY chart for two players.
- A CN or HCN counts twice among the long notes, as its end is judged too in beatoraja.
- A STOP without a `#STOPxx` above 0, and a BPM change within the same whole BPM, no longer meet a skin's conditions for STOPs and BPM changes. Random courses filter STOPs by the same rule.
- A chart's length ends with its last note, mine, sound or image. The select screen left out mines and images, and random courses counted BPM changes after the last of them.
- The condition for a chart that comes with a text file (`HAS_TEXT` 175, `NO_TEXT` 174) reads the files of the chart's folder on the select, decide, play and result screens. Only the play screen lit one, by the texts the notes show.
