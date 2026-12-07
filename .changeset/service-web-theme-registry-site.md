---
'@be-music/service-web-theme': patch
---

Fix `serviceSite` treating a Registry host as production: `registry.preview.be-music.app` now resolves to the preview site, so the Registry preview's footer, its "try in Be-Music Play" link and its follow links stay in the preview environment.
