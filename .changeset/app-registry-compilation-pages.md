---
'@be-music/app-registry': minor
---

Add Compilation and public pages: authors create Compilations, add and order releases, publish Editions and take them down from `/compilations`, and allow every public Compilation to list a published release from its draft page. Artists, Organizations and Compilations get public pages listing what they publish, with a link that tries each track in Be-Music Play, their catalog URLs and an "Add to Be-Music Play" link; a track has a page under its Publisher (`/artists/:slug/tracks/:trackId`, which `/tracks/:id` leads to) with its charts. `/artists`, `/tracks`, `/compilations`, `/courses` and `/difficulty-tables` list and search what is public, and the last three also hold a signed-in Account's own with the form that creates one.
