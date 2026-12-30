---
'@be-music/chart-audio-renderer': patch
---

A rendered chart no longer sounds its invisible notes (`#xxx31`-`39` / `41`-`49`, their 24 / 48 KEY lanes and bmson `key_channels`), which AUTO play and the previews keep silent. An invisible note after the last sound no longer lengthens the file either, and a `97` / `98` volume change past a negative-BPM reversal no longer takes effect.
