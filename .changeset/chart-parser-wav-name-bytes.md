---
'@be-music/chart-parser': patch
---

`parseBMSBytes` lists in `bms.wavNameBytePrefixes` only the `#WAV` file names whose text does not tell their first two bytes. It listed every name, which took time to build and to keep for a chart with hundreds of sounds. Use `wavNameBytePrefixOfText` from `@be-music/chart-model` for a name that is not listed.
