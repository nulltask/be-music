---
'@be-music/service-web-theme': minor
---

Add `SERVICE_STYLESHEET_PATH` and `SERVICE_STYLESHEET_HEADERS`, so a service serves `SERVICE_CSS` as a file named after its content hash, which browsers can keep for a year, instead of inlining it into every page.

The stylesheet also takes only the Basecoat components the pages use, listed in `scripts/build-css.ts`, instead of all of Basecoat: it shrinks from about 240 KB to 123 KB (26 KB to 15 KB gzipped).
