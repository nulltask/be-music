---
'@be-music/player-browser': patch
---

Make a PRACTICE bar audition sound at once instead of after its samples decode: with a chart of whole-track stems (most bmson, many Bemuse server songs) the first press waited seconds. `ChartPreviewEngine.prepareWindows` now decodes every sample of the chart in the background while the bar picker is open, nearest the bars picked first, and the window previews share decodes with the play through the audio service's `chartSamples` (the new `sampleCache` engine option), so a play of the chart and its auditions decode each file once between them.
