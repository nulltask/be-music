# @be-music/service-notifications

## 0.2.1

### Patch Changes

- Updated dependencies: `@be-music/service-web-theme@0.12.0`

## 0.2.0

### Minor Changes

- bdba9ff: `pushSettingsPage` and `pushSettingsTitle` replace `notificationsPage` and `notificationsTitle`: the page holds the push settings alone. The list under the bell loads older notifications as it is scrolled, through `?cursor=` of `/notifications/recent`.
  
  A notification read before its push was sent no longer takes in later events, which told people again of what they had seen. Later events start a new notification.

### Patch Changes

- Updated dependencies: `@be-music/service-web-theme@0.11.0`

## 0.1.0

### Minor Changes

- 460ac30: Add the notifications the Registry and the Scoreboard share: the stored list behind the header’s bell, the notifications page, the settings that choose which kinds are pushed, and encrypted delivery by Web Push. Save the selected notification types when the browser subscribes.

### Patch Changes

- Updated dependencies: `@be-music/service-web-theme@0.10.0`
