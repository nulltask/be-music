---
'@be-music/player-browser': patch
---

Skin and chart images no longer pile up in memory or go missing:

- Leaving an LR2 select, decide or result screen, or changing the select skin, frees the sheets of its `#LR2FONT` bitmap fonts, which can take hundreds of megabytes. Sheets that finish loading after the screen is left are freed too.
- The beatoraja select screen keeps the `#STAGEFILE`, `#BACKBMP` and `#BANNER` images of the charts last shown, up to 24, and frees older ones. It kept every image it had shown until it was closed.
- beatoraja skins find a chart's `#STAGEFILE`, `#BACKBMP` and `#BANNER`, and the stage images of a NONSTOP course, wherever the other skins do: under another letter case or image extension, and one folder up from the chart.
