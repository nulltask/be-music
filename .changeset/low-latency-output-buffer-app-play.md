---
'@be-music/app-play': minor
---

Options → Audio gains Output buffer (next play). Standard (default) keeps the browser's interactive buffer; Small asks for the smallest one, which shortens the output latency by a few milliseconds where the browser offers it (5–7 ms in Chrome on a Mac) but may drop out at a busy moment such as loading.
