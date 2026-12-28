---
'@be-music/app-registry': minor
---

Add Studio, where an author manages their work apart from the public pages, under the Artist or Team they act as.

- `/studio` gives an overview: how many works of each kind the Artist or Team has and how many are published or in progress, a button to make each, the registrations that need fixes, and its latest work. `/studio/tracks` and `/studio/packages` list its tracks and Packages, newest created first, with when each last changed, a track's state and a Package's visibility.
- A switcher chooses who the Account acts as. New drafts and Packages start under the Publisher it shows, and the lists show what that Publisher owns. The choice is remembered across visits, and every operation still checks the Account's role under the Publisher it names. Its last item makes a Team in a dialog, and the new Team becomes who you act as on the page you were on.
- A New menu creates a track, by uploading its files in a dialog, or a Package, whose edit page opens after its dialog is sent. A link beside it opens the public page of the Artist or Team.
- Explore and Studio in the header switch between browsing and managing and keep the category you are in. Choosing Studio inside Studio opens the overview.
