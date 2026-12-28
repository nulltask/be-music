---
'@be-music/app-dashboard': patch
---

Fix guest accounts: keeping one with a passkey, Google or Discord now replaces its session, so the other services stop showing the guest at once; a guest older than a day can register a passkey; and a guest who signs in to another account from a service gets the sign-in page instead of returning as the same guest. When signing up with a passkey creates no passkey, the welcome says so.
