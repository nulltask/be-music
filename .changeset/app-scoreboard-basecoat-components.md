---
'@be-music/app-scoreboard': patch
---

Fix help cards losing their place: the cards marked themselves with `data-tooltip`, Basecoat's tooltip attribute, which pinned them in the page flow and could draw an empty bubble on hover. The sign-in and sign-up dialogs now use Basecoat's dialog, and the help "?" button is a Basecoat ghost icon button at its former size, so a line holding it keeps its height.
