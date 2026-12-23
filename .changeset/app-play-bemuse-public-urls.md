---
'@be-music/app-play': patch
---

The Bemuse server field now requires a public HTTPS URL without embedded credentials or secret query parameters. Be-Music Play skips blocked URLs in older lists and applies the same checks to linked files before requesting them directly or through the proxy.
