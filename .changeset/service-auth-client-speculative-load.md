---
'@be-music/service-auth-client': patch
---

Fix pages opened from the address bar or a bookmark showing as signed out until the next page: the browser had prerendered them without the silent sign-in, and showed that copy. A speculative load that would start a silent sign-in now gets `503`, so the browser navigates for real and the sign-in runs.
