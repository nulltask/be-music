[Japanese version](./README.ja.md)

# @be-music/service-notifications

Notifications for the Registry and the Scoreboard: how they are stored, the list under the header's bell, the page of the push settings, and their delivery by Web Push. [Services and environments](../../docs/services.md#8-notifications) describes what people see and how to set the key; [ADR 0080](../../docs/adr/0080-notifications-per-service.md) explains the design.

```mermaid
flowchart LR
  change["A change in the service"] -->|noticeStatement| row[("notification")]
  row --> bell["Bell in the header"]
  row -->|"deliverPushes (Cron Trigger)"| check{"Unread, and the kind not turned off?"}
  check -->|yes| push["Push service of each browser"]
  push --> worker["/sw.js shows it"]
  check -->|no| done["No push"]
```

| Entry      | Used by          | Holds                                                                                            |
| ---------- | ---------------- | ------------------------------------------------------------------------------------------------ |
| `.`        | The Worker       | Storing (`noticeStatement`), delivery (`deliverPushes`), the page's requests, the service worker |
| `./page`   | The Worker       | The page of the push settings                                                                    |
| `./client` | The browser      | The elements of the page and of the bell, and `stopPushForSignOut`                               |
| `./schema` | The Worker's ORM | The three tables, which each service re-exports from its schema and creates in its migrations    |

## Adding a kind

A service words its own notifications. To add a kind:

1. Build a `Notice` where the event happens. Keep only the values the text needs in `item`, and give it a `key` that names the event, so telling of it twice adds nothing.
2. Run its statement in the batch of the change, or right after it. A notice may find nobody to tell, so no other statement may depend on what it changed.
3. Add the kind and its texts to the service's `describeNotification` and `kindLabels`. The bell and the push use the same words.

`groupKey` decides what joins: events of one group share a notification until its push is out. `delayMs` keeps the push waiting for more of them, and `quietMs` drops an event if the account was told of the group lately.

## The key

`node scripts/generate-key.ts` writes a new `VAPID_KEY` to a pipe and refuses to print it on a terminal.
