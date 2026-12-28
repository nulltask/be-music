---
'@be-music/app-play': minor
---

Add Be-Music Registry Artists, Teams, Packages, Tracks and charts to the library. An "Add to Be-Music Play" link (`/library/add?type=…&id=…`) opens a dialog that adds the target or removes it, and the select screen lists the charts of every catalog the account subscribes to, each release once.

- The charts are listed before their files are downloaded, in the Package's order, and the chart you pick is loaded when play starts. A row shows the note count, duration and BPM range its catalog states, then the chart file's own title, artist, genre, level, BPM, notes and length once it is read.
- Preview audio and banners load without downloading the chart. Ghosts, ranking targets and replay slots work before the chart is read too, by the chart fingerprint its catalog states.
- The dialog asks before it removes a target and names the subscriptions that keep it in the library, such as a Package that also holds the chart. A target already there through another subscription says so before it is added on its own.
- A target can be kept in its source folder only, and single charts or a whole track can be hidden from the library and restored. These choices sync across signed-in sessions, and a retry does not overwrite what another device changed.
- The library is read again on coming back to the page and when the folders are reloaded. Catalogs are read a few at a time and revalidated with ETags, and the last complete one stays listed until a refresh succeeds.
- The Registry's charts stay in the library when an ended session cannot be renewed.
- An invalid catalog or subscription target is refused before a request is sent.

The first 32 charts of a large local folder can be played while the rest are being parsed.

A local-only mode in Options → Library & records uses local folders without contacting account or catalog services, and keeps its history and favorites apart from signed-in sessions.
