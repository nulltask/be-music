---
'@be-music/service-web-theme': minor
---

`dialog.css` turns Basecoat dialogs into half-height sheets at the bottom of the screen in windows narrower than 640 px. The service theme includes it, and the Scoreboard's stylesheet imports it. `dialogCloseTemplate`, exported for the server and the client, is the ✕ in a dialog's top right corner, and the sign-in and sign-up panels carry it. A dialog's body, and a list with the `scroll-fade` class, fades out at the edge where it goes on, in browsers with scroll-driven animations.
