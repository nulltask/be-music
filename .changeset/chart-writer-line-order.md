---
'@be-music/chart-writer': patch
---

Fix an edited BMS chart playing differently once it was written. Changing only the title could turn a long note into two notes, or swap a note, mine, BPM, STOP, SCROLL or SPEED object for the one of a `#RANDOM` branch, because every line outside the branches was written above them. A line that comes after a branch line of its measure and channel now stays below that branch, and so does a `#WAVxx` line, whose order LR2's EXTRA MODE goes by. The branch lines that do not count are written too, instead of being left out.

Fix notes from measure 1000 on being written at the start of the BMS. BMS has only measures 000 to 999, so exporting a longer chart now throws a `RangeError`.
