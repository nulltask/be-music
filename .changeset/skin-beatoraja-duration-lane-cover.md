---
'@be-music/skin-beatoraja': patch
---

Fix the white and green numbers 1312-1327 differing from beatoraja's. The "lane cover on" ids now subtract the lane cover the player set even while it is off, and the green ids are rounded once instead of twice, which put about one in eight off by one. While `cover` slides to a new setting they read the setting itself, passed as the new optional `settledCover`. Numbers 312 and 313 do not change.
