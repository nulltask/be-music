---
'@be-music/player-browser': patch
---

Stop the select screen's `#PREVIEW` from restarting, and its `#BANNER` from flickering, as the cursor moves between charts that name the same file (the charts of one track mostly do). The chart preview plays on at the new chart's `#VOLWAV` level, and a chart without `#PREVIEW` keeps the in-place preview playing when its first seconds sound the same (the same files, times, slices and level, whatever the lanes), and the LR2, beatoraja and Be-Music Skin select screens keep chart images (`#BANNER`, `#STAGEFILE`, `#BACKBMP`) by file rather than by chart, so they stay shown instead of loading again.
