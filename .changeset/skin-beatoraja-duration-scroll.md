---
'@be-music/skin-beatoraja': patch
---

Fix the hi-speed, lane cover, white and green numbers differing from beatoraja's:

- The current white and green numbers (312 / 313) ignored `#SCROLL` and `#SPEED`. They divide by the scroll rate at the playhead, which the chart facts carry as `scrollRateAt`, and read 0 while `#SCROLL` is zero or negative. The green number 313 drops its fraction instead of rounding it, as beatoraja's integer division does.
- With the floating hi-speed, the lane cover number (14) and 312 / 313 counted a LIFT that was switched off, so SUDDEN+ at 300 read 333.
- The "lane cover on" ids among 1312-1327 subtract the lane cover the player set even while it is off, and the green ids are rounded once instead of twice, which put about one in eight off by one. As in beatoraja, 1312-1327 leave `#SCROLL` and `#SPEED` out.
- 10, 311 and 312 are computed on 32-bit floats like beatoraja's, which corrects values that were off by one: a hi-speed of 1.05 reads 104 on number 10, as there.

While `cover` slides to a new setting, 14, 314 and 1312-1327 read the setting itself, passed as the new optional `settledCover`.
