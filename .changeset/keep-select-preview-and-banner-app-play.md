---
'@be-music/app-play': patch
---

On the select screen, moving between charts of one track that share a `#PREVIEW` and a `#BANNER` keeps the preview playing and the banner shown, instead of restarting the preview and flickering the banner. Charts without a `#PREVIEW` keep their preview playing too when they sound the same, and `#STAGEFILE` / `#BACKBMP` stay shown like the banner.
