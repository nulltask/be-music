---
'@be-music/app-dashboard': patch
---

Separate sign-up from sign-in: two tabs, at `/sign-up` and `/sign-in`, each offer a passkey, Google and Discord, in a column of their own on wide screens. Guest access is available under both, with a note that a guest account works only in this browser until a sign-in method is added. Home page calls to action open sign-up, and service sign-in links open sign-in.

Profile setup shows the display name first and groups the handle and avatar under optional settings, with a live preview next to it on wider screens. Uploading an avatar preserves unsaved edits. On the final screen a guest can add a sign-in method, and an account goes on to Play, Scoreboard, Registry or the Dashboard, or returns to the service that requested sign-in.
