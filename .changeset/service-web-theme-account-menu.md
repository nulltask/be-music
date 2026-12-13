---
'@be-music/service-web-theme': minor
---

Open a menu from the signed-in avatar in the service header instead of going straight to Account settings. The menu shows who is signed in, the service's own links (`accountMenu.links`), Account settings (`accountHref`) and, when the service gives one, Sign out as a form (`accountMenu.signOut.formAction`) or as a button the page handles (`data-service-header="sign-out"`). `accountNewTab` now opens only Account settings in another tab.
