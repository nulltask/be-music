---
'@be-music/app-registry': minor
---

Add the Be-Music Registry, a Cloudflare Worker where authors publish their BMS, with the API for who publishes: one Artist per Account, projected from its Accounts profile, and Teams with owner, admin and editor roles, invitations and search. Creating requests take an `Idempotency-Key`, errors are `application/problem+json`, and every update is audited. The package README lists the D1 databases, R2 buckets and secrets a first deployment needs.

- The Profile page (`/settings`, also `/me`) edits the Artist's bio and links, which are reordered by dragging a handle or with the up and down buttons. The Teams page (`/teams`) says what a Team is for, lists the Account's Teams and starts one, and each Team's management page renames it, changes members' roles, removes members and invites an Artist by handle, with suggestions as you type and a link shown once.
- A Team's slug is optional: its ID stands in for it in the URL. The form that creates a Team does not ask for one, its settings set one later, and clearing it goes back to the ID. Searches do not match an ID used as a slug.
- Owners and admins upload an avatar for a Team (shrunk to a 256 px WebP in the browser, at most 128 KB), and without one the Registry draws a turntable from the Team's ID. Every page that names a Team shows it, clipped to a squircle so a Team reads apart from an Artist's circle.
- `GET /v0/artists` and `GET /v0/teams` list the newest created first, and a search of any accepted length finds the names that contain it.
- The pages call Artists and Teams Creators, so one word names whoever publishes there; code and the API keep `publisher`.
