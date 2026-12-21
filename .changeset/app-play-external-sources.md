---
'@be-music/app-play': minor
---

Add a Catalogs tab to Options → Library & records for catalogs and release manifests from other sites: a URL is read once to tell what it is, kept in the synced settings, and its releases load into the Library on every start. A Bemuse server URL joins the Bemuse servers, a Registry URL opens the follow dialog, and URLs on private hosts, with credentials or with a token in the query are refused.

Check external source URLs before detection. Omit credentials and referrers on document requests and reject redirects.
