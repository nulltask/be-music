---
'@be-music/app-dashboard': patch
---

Accounts issues access tokens for the Registry's API as a resource of its own (`REGISTRY_API_AUDIENCE`), next to the Scoreboard's: signing in to the Registry asks for a token bound to the Registry, and neither service accepts a token issued for the other.
