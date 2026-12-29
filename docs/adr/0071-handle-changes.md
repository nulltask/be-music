[Japanese version](./0071-handle-changes.ja.md)

# 0071: Limit handle changes, and release former handles in time

## Context

A handle names one account, holds 3 to 15 characters, and appears in player and Artist URLs. Accounts used to let a player change it at any time and kept every handle they left reserved for them without an end. One account could therefore take any number of handles out of use, and a guest account, which anyone can make without signing in, could do the same. Short and well-known words would run out first.

Other services limit changes, release former handles, or do both:

| Service   | Changes                          | Former handles                                                             |
| --------- | -------------------------------- | -------------------------------------------------------------------------- |
| YouTube   | Twice in 14 days                 | Held for 14 days                                                           |
| Twitch    | Once in 60 days                  | Held for at least 6 months (as announced in 2017)                          |
| RuneScape | Once in 28 days                  | Held for at least 35 days                                                  |
| Bluesky   | No limit of days                 | Only the most recent `.bsky.social` name stays reserved, without an end    |
| GitHub    | No limit of days                 | Released at once; the names of popular repositories under them are retired |
| osu!      | A price that rises with each one | Released after inactivity                                                  |

Releasing a handle has a cost too: a link to the old handle then leads to someone else, who can pose as its former owner.

## Decision

Accounts applies four rules.

1. **A handle changes once in 30 days.** Two changes are free of the wait: the first pick, which replaces the generated handle, and going back to the handle the account left last. Going back starts another 30 days.
2. **Only the handle an account left last stays reserved without an end.** An earlier one is reserved for 180 days from the day the account left it, and then anyone may take it.
3. **A guest cannot choose a handle.** It keeps the generated one until it adds a passkey, Google or Discord. A limit per account means nothing while accounts are free to make.
4. **An inactive account keeps its handle.** Be-Music has no measure of inactivity that covers every service, and the first three rules bound what one account can hold.

```mermaid
flowchart LR
  current[Current handle] -->|the account changes it| last["Last former handle: reserved without an end"]
  last -->|the account goes back| current
  last -->|the account changes again| earlier["Earlier former handle: reserved for 180 days from the day it was left"]
  earlier -->|180 days pass| free[Anyone may take it]
```

With one change in 30 days and a hold of 180 days, an account holds its current handle and about six former ones at most.

A former handle keeps leading to its account until someone else takes it. `handle_history` already records when each handle was left, so the rules need no migration, and they apply to handles left before this decision.

**A generated handle is an adjective, a noun and four digits**, as in `happy_note_0427`. It replaces `player_` and eight random characters, because a guest now shows it for longer. Handles hold no hyphen, so `_` joins the parts. There are about 29 million combinations, and Accounts draws again when one is taken. Handles generated earlier stay as they are.

## Consequences

- Accounts answers a refused change with `403`: `guest-handle`, or `handle-change-too-soon` with `nextChangeAt`. The account page shows the date and the handle the player can go back to.
- The Scoreboard and the Registry copy the handle and learn of a change only when that player returns ([ADR 0009](./0009-accounts-profiles.md)), so a copy can still show a handle that Accounts has given to another account. Accounts' answer wins: when the new holder arrives, the Scoreboard gives the stale player a generated handle. The Registry asks Accounts for the stale Artist's present handle, and uses the Artist's ID when that handle is not free or the account is gone.
- Until the new holder opens the Scoreboard or the Registry, the old handle's page there still shows its former owner.
- The Scoreboard in local development, which runs without Accounts, changes handles without these limits.
