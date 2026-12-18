---
'@be-music/app-registry': minor
---

Add chart subscriptions: `PUT`/`DELETE /v0/me/subscriptions/chart/:id` follows one logical chart, and `/v0/catalogs/chart/:id` lists the latest public Release of its Distribution narrowed to that chart. `GET /v0/me/library/contains?type=&id=` lists the subscriptions that bring a target into the Account's library, so a page can say why a chart is there.
