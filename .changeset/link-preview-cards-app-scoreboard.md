---
'@be-music/app-scoreboard': minor
---

Charts, courses, players, chartsets and events now have their own picture in link previews, where they used to show the site's. A player's shows their avatar, an event's the avatar of who runs it, and a chart's the `#STAGEFILE` and `#BANNER` when the Registry publishes the chart.

Store the `User-Agent` header of each score and course submission, so a bug report can be traced to the browser and operating system that sent the play. It is kept for triage only: neither the API nor the pages show it.
