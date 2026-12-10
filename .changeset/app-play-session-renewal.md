---
'@be-music/app-play': patch
---

Fix a play sent from a player left open for more than ten minutes failing with "sign in first": the player's session had ended, so before sending a play or a course run it now renews the session in a hidden frame while Accounts is still signed in, and sends again once if the session ended between the check and the send.
