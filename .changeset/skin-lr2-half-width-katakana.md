---
'@be-music/skin-lr2': patch
---

Show half-width katakana and the IBM extension characters, such as 髙, 﨑 and ⅰ to ⅹ, in LR2 bitmap fonts (`.lr2font`). They were left blank in titles, artists and other text: the codes of the katakana were not looked up, and the extension characters were looked up under NEC's second set of codes, which Windows, and so the fonts, do not use.
