---
'@be-music/skin-lr2': patch
---

Loading an LR2 theme reads the `#INFORMATION` type of each `.lr2skin` once instead of once for every skin it looks for, which also unpacks one in a DXA archive once, and keeps its Shift_JIS decoder and default ops between skins. A real theme's skins load 2 to 5% sooner.
