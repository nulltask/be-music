---
'@be-music/app-play': patch
---

Use Basecoat's components where the Play page drew its own:

- The embedded preview's loading bar is Basecoat's progress bar instead of a native `<progress>`, with a sweeping bar while the size is unknown that stays still under reduced motion.
- The library's add dialog uses Basecoat's dialog layout, with its buttons in the footer.
- Help's key labels are Basecoat's `.kbd`, and the history-scope and carried-LN checkboxes are Basecoat checkboxes like their neighbours.
- The account form's "or" divider is Basecoat's separator.
- The start screen's shell no longer shares its class with Basecoat's empty state, which had centred Help's text and narrowed the footer until overridden.
