---
'@be-music/service-web-theme': minor
---

Add `SERVICE_STYLESHEET_PATH` and `SERVICE_STYLESHEET_HEADERS`, so a service serves `SERVICE_CSS` as a file named after its content hash, which browsers can keep for a year, instead of inlining it into every page.
