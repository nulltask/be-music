---
'@be-music/app-registry': minor
---

Serve the public reading API's OpenAPI document (`/v0/openapi.json`) and versioned release and catalog schemas. Allow cross-origin conditional reads of public catalogs and manifests. `GET /v0/pages/resolve?path=` answers the type, ID and name of what a public Artist, Team, Package, Course or difficulty table page is about, so a client can add it from the page's address.
