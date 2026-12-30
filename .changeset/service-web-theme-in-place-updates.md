---
'@be-music/service-web-theme': minor
---

Add `watchInPlaceUpdates()` and `holdControls()` to the client entry. The first follows each htmx update by itself and refuses an answer of a failing server or one without the page's part, which htmx would put into the page as nothing; the second turns controls off during an action and leaves those the server keeps off alone.
