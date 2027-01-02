---
'@be-music/player-browser': patch
---

Fix every scratch counting twice on an IIDX controller in its beatoraja mode. That mode reports the turntable as a digital axis, at full scale while the disc spins and centred once it stops, and the return to the centre was read as a second scratch the other way. The player now tells a digital axis from an analog one by its movement, in play and on the menus, with no option to set.
