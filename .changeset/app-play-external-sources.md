---
'@be-music/app-play': minor
---

Add a Catalogs tab to Options → Library & records for catalogs and release manifests from other sites. A URL is read once to tell what it is and kept in the synced settings, and its releases are listed in the library on every start. A Bemuse server's URL joins the Bemuse servers, and the address of an Artist, Team, Package, Track, Course or difficulty table on the Be-Music Registry opens the dialog that adds it to the library.

- URLs on private hosts, with credentials or with a token in the query are refused. Document requests omit credentials and referrers and reject redirects.
- **Show only in source folders** keeps the charts of a Bemuse server, external catalog or release manifest out of Library and Level unless another registration includes them. They stay playable from their source.
- **Check for catalog updates** tells how many subscription and external catalogs have changed without replacing the list, and **Load more levels, years and events** loads the next page of those lists from the Registry.
