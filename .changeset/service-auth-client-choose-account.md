---
'@be-music/service-auth-client': minor
---

Add `CHOOSE_ACCOUNT_PARAM`, which a service puts on its sign-in URL so a guest can sign in to another account, and drop `alreadyContinuing` from `socialSignInToStart`. A silent sign-in that fails for any reason now returns to the page and pauses, also after an explicit sign-out, and a sign-in may take up to an hour.
