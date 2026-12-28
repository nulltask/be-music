---
'@be-music/chart-writer': minor
---

Add a Bemuse writer: `packBemuseAssets` packs sounds into `.bemuse` chunks and `assets/metadata.json` as the official packer does, and `planBemuseChunks` with `writeBemuseChunkGroup` do the same one chunk at a time from the sizes, and `bemuseChartEntry` / `bemuseSongEntry` compute a music server's chart and song entries (keys, scratch, note count, time-weighted BPM and duration) the way bemuse-indexer does. The sub-artist of an entry is the chart's `#SUBARTIST`, or KaleidBeat's `#MAKER` without one. `bemuseExportSupport` says whether Bemuse can play a chart (BMS in 5K or 7K).
