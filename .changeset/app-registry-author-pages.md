---
'@be-music/app-registry': minor
---

Add the Registry's author pages: a list of the Account's drafts, and a draft page with a resumable upload of files, folders and ZIPs (an author who comes back finds the button to finish an upload whose files all arrived, or is told which files to pick again), the scan's results, the track information and the rights. Record each rights declaration with the uploader's role, the uses granted, the terms version, the Account, the Publisher and the time, and add `GET /v1/drafts`. Opening an author page after the ten-minute session ends signs the author in again through Accounts without a prompt, as on the Scoreboard and the Play. An upload that runs past the session renews it in a hidden frame and goes on; when that fails it pauses and asks the author to sign in again in another tab.
