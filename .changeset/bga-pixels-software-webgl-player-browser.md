---
'@be-music/player-browser': patch
---

Fix the page freezing for seconds whenever a colour-keyed BGA video restarts, and colour-keyed or ARGB-tinted BGA stuttering, where WebGL draws in software (no GPU, as on a CI runner, or a GPU the browser blocks): that work ran on a WebGL context drawn on the CPU, and reading each result back held the main thread. It now runs on the CPU path there, as it already did without WebGL2.
