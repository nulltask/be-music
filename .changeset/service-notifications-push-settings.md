---
'@be-music/service-notifications': minor
---

`pushSettingsPage` and `pushSettingsTitle` replace `notificationsPage` and `notificationsTitle`: the page holds the push settings alone. The list under the bell loads older notifications as it is scrolled, through `?cursor=` of `/notifications/recent`.

A notification read before its push was sent no longer takes in later events, which told people again of what they had seen. Later events start a new notification.
