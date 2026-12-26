---
'@be-music/skin-beatoraja': patch
---

Fix the hi-speed, lane cover, LIFT, white and green numbers (10, 311, 14, 314, 312 and 313) differing from beatoraja's. 14 and 314 dipped towards 0 for a moment when SUDDEN+ or the LIFT was switched on or off; they now keep showing the height the player set. With the floating hi-speed, 14, 312 and 313 counted a LIFT that was switched off, so SUDDEN+ at 300 read 333. 10, 311 and 312 are now computed on 32-bit floats like beatoraja's, which corrects values that were off by one: a hi-speed of 1.05 reads 104 on number 10, as there.
