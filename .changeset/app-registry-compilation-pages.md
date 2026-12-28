---
'@be-music/app-registry': minor
---

Add the Registry's public pages. They list only what is public, the same works to a visitor and a signed-in Account.

- `/artists`, `/tracks` and `/packages` list and search what is published, newest created first. `/artists` lists Teams beside Artists, each with its members' avatars.
- An Artist's page (`/artists/:slug`, also `/users/:slug`) and a Team's page (`/teams/:slug`) put the profile, with its avatar, links and Teams or members, beside the public works on wide screens and above them on phones. The tracks come first, then the Packages. Pending invitations stay private.
- A Package's page lists its latest Edition in order.
- A track's page under its Publisher (`/artists/:slug/tracks/:trackId`, which `/tracks/:id` leads to) lists its charts with their key modes and levels.
- The pages link the native catalog, and an Artist's, Team's or Package's page also its Bemuse music server.
- Rows read the same way in every list: who, then what, then when, with a count, a state and the actions at the end. A track's row names its charts' key modes and level span (`7KEY / 14KEY`, `Level 3–12`), a Package's row counts its tracks, and dates are relative within a week. On a narrow screen the details are one line cut at its end, with the key modes and level right after the artist.
- A click anywhere on a row opens its detail, while the row's own buttons and links keep their actions.
- Artists, Teams, tracks and Packages each carry their own icon and colour wherever the Registry names or links one. The icons are decorative, so screen readers read the names alone.
- Detail and edit pages show a breadcrumb trail: a public work sits under its list and its Publisher, and an author's page under Studio.
- An address with a malformed percent-escape, such as `/artists/%`, answers 404.
