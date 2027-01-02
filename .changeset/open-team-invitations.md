---
'@be-music/app-registry': minor
---

Invite someone who has no Be-Music account yet to a team. Leave “Who to invite” blank to get an invitation link for anyone: the page it opens leads to making an account and back, and the first person to accept the link joins. `POST /v0/teams/:id/invitations` takes the same invitation without `artistId`.

Revoke a pending invitation from the team's page or with `DELETE /v0/teams/:id/invitations/:invitationId`. When a member leaves, is removed or is demoted, the open links they could no longer make stop working.
