---
'@be-music/app-scoreboard': patch
---

On a phone, dialogs open as half-height sheets that slide up from the bottom of the screen, instead of small boxes in its middle. Deleting an event and clearing the reference scores ask in the same kind of dialog rather than in the browser’s own prompt. Every dialog has a ✕ in its top right corner that does what Cancel does, and only the dialog’s body scrolls, so the ✕ and the buttons stay in view. The body fades out at the edge where it goes on, in browsers with scroll-driven animations.
