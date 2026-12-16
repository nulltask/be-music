---
'@be-music/service-web-theme': minor
---

Add `localTimeTemplate` and the `<be-music-local-time>` element, which `defineServiceUI()` now registers, so a service page shows a time in the viewer's time zone over its server-rendered UTC text. The footer's build time uses it, and `localTimePresentation` moves here from the Scoreboard with new `date` and `datetime` styles.
