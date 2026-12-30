---
'@be-music/player-engine': patch
---

Make every branch's version of a note a long note under ADD LN, CN, HCN and ALL. On a chart whose `#CONDITIONAL` branches change the tempo, a note after the block has one version for each tempo. Only the last was converted, so a play that stayed on the default branch met a tap, and its tail was placed on the clock of the default chart, which could put it before the head and made watching the replay show a tap.

A replay is also opened when the notes it made long share a lane and a microsecond, as at an extremely high BPM. It was refused with "Invalid recorded long-note addition placement".
