---
'@be-music/app-registry': minor
---

Rights reports no longer pause distribution automatically. Moderators can hold a release for any report with `hold` on `POST /v0/admin/reports/:id/decision`, take it down or dismiss the report. Dismissal lifts the hold. Existing holds remain until a moderator decides. Admin forms and API routes return 404 for anyone without moderator access.

Download all eligible tracks in a package as one resumable ZIP from the package page or list. Choose original or compact files. Each track has its own folder.

The header bell shows registration results, Team invitations and moderation decisions for 90 days. Invitees can accept invitations directly, and moderators receive new reports. Choose which notifications to receive by Web Push.

Track updates inherit the current revision’s visibility and public package permissions. Studio centers the creation buttons in empty lists and stays highlighted on the upload terms page.

A progress bar shows page loads, searches and form submissions. On phones, dialogs open as half-height sheets. The close and action buttons stay visible as the body scrolls, with a fade where more content follows in supported browsers.
