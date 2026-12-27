---
'@be-music/player-engine': patch
---

Fixes to held lanes, PRACTICE, seeking and re-judging:

- A held scratch long note no longer ends when one of two keys on the scratch lane comes up, as when the turntable turns back. Under `lr2`, `dx` and `plugout` the lane now comes up with its last key, as LR2 reads the turntable's two directions as one button. `beatoraja` keeps its rule, by which only the key that started the note lets it go. Re-judging follows the same rule.
- PRACTICE no longer loses a press for the first beat of the next round. A press around the loop that hits one of the next round's notes is judged in that round, as early or late as it was made.
- AUTO sought past a negative-BPM reversal draws the lanes where a play from the start draws them. It mirrored them at the second sought.
- A play started or sought behind a judged FREE ZONE no longer sounds the zone's notes at once under AUTO SCRATCH.
- Re-judging under `beatoraja` runs the release margin of a long note on past a negative-BPM reversal, as the live play does. The margin never ran out there, so the counts could differ from the play's.
