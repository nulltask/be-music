---
'@be-music/service-web-theme': minor
---

The service header shows only the avatar of the signed-in account, or a user icon for an account without one, with the handle in a tooltip on it, and opens a menu from it instead of going straight to Account settings. The menu shows who is signed in, the service's own links (`accountMenu.links`, whose `kind` is `dashboard`, `player`, `registrations`, `settings` or `teams` and picks the icon), Account settings (`accountHref`) and, when the service gives one, Sign out as a form (`accountMenu.signOut.formAction`) or as a button the page handles (`data-service-header="sign-out"`). `accountNewTab` now opens only Account settings in another tab.
