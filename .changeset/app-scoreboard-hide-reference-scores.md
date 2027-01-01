---
'@be-music/app-scoreboard': patch
---

Hide the import of LR2 and beatoraja reference scores by default: the home page no longer links to it, `/references` answers 404, and chart pages leave the saved scores out. Set `SHOW_REFERENCE_SCORES=true` to show them.
