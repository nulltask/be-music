---
'@be-music/app-registry': patch
---

The draft page no longer reloads every five seconds while a job runs, which restarted the Be-Music Play preview each time. It now reads itself again with htmx and morphs the result into the page, so the progress moves while the preview keeps playing, and its forms (preparing, cancelling and retrying a job, the registration, the add-on policy, removing files) are sent in place. The registration dialog waits for the job to end before it opens on its own. Without the client script the page reloads and posts as before.
