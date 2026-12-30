---
'@be-music/player-engine': patch
---

Play back a replay that records no reversal activation as it is judged again, on a chart whose `#CONDITIONAL` blocks come with a negative BPM. Playback judged the presses past the reversal on the running clock instead of the mirrored one, so an empty POOR there was lost.
