---
'@be-music/app-registry': patch
---

The Registry's pages, in English and Japanese, share the header and footer of the other Be-Music services.

- The header switches services and languages, and the language picked there is kept for the following pages.
- The header shows the signed-in Account's avatar from its Accounts profile, or a user icon without one, with the handle in a tooltip; a guest is named by its profile too. It opens a menu with Studio, the Account's public page, Profile, Teams, Account settings and Sign out.
- The Registry shares the sign-in state with Accounts and the other services on the site's domain, so it signs in on its next page after a sign-in elsewhere, signs out with any other host, and signing out here signs every host out. When a silent sign-in fails, a public page shows signed out.
- The current scope (Explore or Studio) and category are underlined, and the underline slides to the link you clicked when the page changes, through browser history too. It stays still when reduced motion is requested.
