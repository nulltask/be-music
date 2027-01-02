---
'@be-music/worker-play': patch
---

Serve the web fonts straight from Static Assets instead of through the Worker. A first visit fetches over two hundred of them for offline use, and each one counted as a billed Worker request.
