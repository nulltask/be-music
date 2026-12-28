---
'@be-music/player-ui': patch
---

`basecoatTheme` carries only the Basecoat components the elements use instead of all of Basecoat: its stylesheet, which ships inside the JavaScript, shrinks from about 222 KB to 92 KB (22 KB to 10 KB gzipped). The elements look the same.
