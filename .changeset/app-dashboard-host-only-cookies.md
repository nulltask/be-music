---
'@be-music/app-dashboard': patch
---

Make every Accounts cookie host-only: the names now carry the `__Host-` prefix instead of `__Secure-`, so no subdomain of the site can overwrite one. The rename signs every account out once.
