---
'@be-music/app-play': patch
---

Use Basecoat's components where the Play page drew its own:

- The embedded preview's loading bar is Basecoat's progress bar instead of a native `<progress>`, with a sweeping bar while the size is unknown that stays still under reduced motion.
- Help's key labels are Basecoat's `.kbd`, and the history-scope and carried-LN checkboxes are Basecoat checkboxes like their neighbours.
