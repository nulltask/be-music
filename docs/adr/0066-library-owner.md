[日本語版](./0066-library-owner.ja.md)

# Separate Recent and Favorites by account

## Context

Recent stored charts and courses in one browser database with no owner. Settings, including favourites, could come from either the device or the account, whichever had the latest edit. On a shared computer that could show one player's choices to the next.

## Decision

At startup Be-Music Play reads `/api/auth/get-session`. A user ID identifies an account, including an anonymous account. A successful null response identifies the browser guest. If the check fails, Recent and Favorites last only for this visit and the player skips settings sync. A verified change of account reloads the page to discard the old lists.

The browser keeps separate positions, favourite marks, Registry rows, settings documents and databases for recent charts and courses. The original `be-music-recent-plays` database stays intact. The player cannot infer ownership, so it leaves those entries out of Recent. This is display separation within one browser profile. Anyone with access to the profile can still inspect its storage.

The owner's settings document is the only stored copy of a player's settings, and a page reads it once, when the owner is known. Seven settings of the device also have a copy under a key that all owners share: the volumes, silent mode, the renderer, the render resolution, the skin effects, the play layout and the number of CPU workers. Only a page that cannot verify the owner reads those copies, so a muted or slow device does not start at the defaults. `DEVICE_SETTINGS` in `device-settings.ts` names each key and its reason, and a test fails when another setting is stored outside the document. What such a page changes stays in a document of its own and reaches no account.

Tabs and devices merge settings by one rule, option by option (`option-settings-merge.ts`). A tab finds its changes by comparing its settings with those of its last save, a device by comparing its document with the one the server last acknowledged. It writes only those changes over the stored document. When two sides changed the same option, the change that reaches the server last stands, so an edit made offline can replace a newer one from another device. Ordering the changes by time would rely on the devices' clocks. The library's lists and the favourites merge entry by entry. A reset returns the options alone to their defaults: it leaves the lists and the favourites in the document, since they are the owner's data and another device may have added to them.

For `GET` and `PUT /api/player-settings`, and for the `DELETE` that earlier versions reset the settings with, the player sends `Be-Music-Library-Owner` with `guest` or `account-` followed by the URL-encoded subject. The Worker derives the R2 key from the session and device cookie and rejects a mismatch with HTTP 409 and `session-changed`. An account session that has expired is such a mismatch too, so the page renews it and sends the request once more if the account is still its own. `stale-settings`, also a 409, means that another device wrote in between, and only that merges the two documents. Requests without the header use the previous contract.

Play also sends this header on subscription and membership queries and on PUT and DELETE requests under `/api/v0/library/`. The Worker strips the header before forwarding the request. It returns HTTP 401 for an expired account session so the page can renew it, and HTTP 409 if the renewed subject differs. Web Locks orders changes to one subscription across tabs of the same origin. Without Web Locks the page queues its own changes.

Before a change, Play reads the revision with GET on `/api/v0/library/subscriptions/:type/:id` and sends it as `Be-Music-Subscription-Revision` on PUT or DELETE, including session retries. Registry checks and advances the revision in the same D1 transaction as the write. It retains the revision after removal. A stale request succeeds if the state already matches and otherwise returns 409. A client without the header can still write unconditionally. This orders accepted changes, regardless of device clock.

Apply Registry migration `0020_subscription_revisions` before deploying Registry, then deploy Scoreboard and Play in that order. Keep the revision table on rollback and revert clients first.

Offline copies of user-selected local folders are shared within the browser profile, like saved folder handles. The player only opens a copy on explicit request. It checks all files on each open. The browser can evict the data.

### A guest merged into an account

A guest of Accounts is an account of its own here. When someone signs in to an existing account from it, Accounts records the merge. Its tokens say how many guests the account has taken in (`https://be-music.app/linked-guest-count`), and its UserInfo answer names them (`https://be-music.app/linked-guests`). The list grows with the account, and a session cookie holds at most 4096 bytes, so no token or cookie carries it. The Scoreboard moves the plays it holds, and asks for the list only when the count has grown. Play moves the rest at the start of a page, once the account's settings are in (`services/linked-guests.ts`):

- `/api/auth/get-session` says whether there are merged guests, and `/api/linked-guests` names them: the Worker asks Accounts with the session's access token, and nothing else counts as proof. A guest who only used the same browser is not named, and neither is the signed-out owner `guest`, so what they stored stays where it is. A page that cannot verify the owner moves nothing.
- `/api/linked-guests/:subject` reads and deletes the guest's copies on the server. The Worker answers `403` unless Accounts names that guest.
- The registry (`player-storage.ts`) says for each value of an account what a merge does with it, and the type check refuses an account's value without that. What the player collected is added: favourites, tables, servers, sources, folder choices, kept Registry charts, and the newest 200 recent charts and courses. Where both chose, the account's choice stays. Options, the select position and the times of sources come from the guest only where the account has none. A well-known table or server that the account removed does not come back.
- Plays that wait to be sent change owner in one transaction, together with the bests sent before, so each play is sent once, for the account.

The guest's copy in the browser is removed once the account's is stored there, and the copy on the server once the server has the account's. Accounts keeps naming the guest, so every visit looks again and adds only what is left. `/api/linked-guests` also says which guests still have a copy on the server, and the page asks for those alone: a visit costs one request, however many guests there were. This covers a guest who played on another device, a visit that stopped halfway, two tabs at once, and an old tab that still stores for the guest. Until the guest's copy is gone, something that the account removes in between can come back once.

## Rollout and recovery

Deploy the Worker before the browser bundle. With an earlier Worker the page learns of no merged guest and moves nothing. Check that a guest and two accounts can keep different favourites, and that a delayed save after sign-out returns 409. On first read the Worker can recover earlier account settings from the account copy. Guest settings from a previous device copy omit favourites. Local legacy settings supply controls without assigning marks to a new owner.

Earlier versions also kept settings under keys that all owners share. Those keys may hold the values of whoever used the browser last, so only the first owner to get a document in this browser takes them. Their checkpoint of the acknowledged document holds only the favourites and the library's lists. Until the server acknowledges a document again, the newer document supplies all other options.

Keep the original keys during rollback. Reverting the browser restores the earlier shared view and leaves the separate stores in place. Roll back the Worker only after clients using the header have retired. A rollback does not copy new history into the shared database.
