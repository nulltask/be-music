---
'@be-music/service-web-theme': minor
---

Add `localTimeTemplate` and the `<be-music-local-time>` element, which `defineServiceUI()` now registers, so a service page shows a time in the viewer's time zone over its server-rendered UTC text. The footer's build time uses it, and `localTimePresentation` moves here from the Scoreboard with three new precisions: `date`, `datetime`, and `recent`, which reads as relative within a week (`3 days ago`) and as a date in the page language's medium style after that (`13 Oct 2026`).
