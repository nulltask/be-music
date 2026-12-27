---
'@be-music/service-web-theme': minor
---

Add `percentDecoded`, which decodes a part of an address or a cookie and answers `undefined` for a malformed escape. `localeFromCookie` uses it, so a malformed language cookie falls back to the browser's language instead of failing the page.
