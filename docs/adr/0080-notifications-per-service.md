[Japanese version](./0080-notifications-per-service.ja.md)

# 0080: Store notifications in each service, and let accounts turn off only their pushes

## Context

The Registry and the Scoreboard had no way to reach someone who had left the page. An author waited on the page for a registration to finish, an invitation reached its invitee only if the sender shared the link, and a player learned that a rival had passed them by opening the Overtaken folder.

Web Push can reach a closed page, but it is unreliable as the only channel: a person has to permit it in every browser, Safari on iPhone and iPad allows it only from the Home Screen, and a push service may drop a message. A push also belongs to one origin, since a browser ties its subscription to the service worker of the site that asked for it. The services run on separate origins with separate databases ([ADR 0009](./0009-accounts-profiles.md)).

## Decision

**Each service stores and sends its own notifications.** The code is shared (`@be-music/service-notifications`); the tables, the service worker, the signing key and the list under the bell are the service's. No service asks another one to notify anybody.

**A notification is a stored row first, and a push second.** The row is written with the change it tells of, and the header's bell lists it for 90 days. The push is sent from that row by a scheduled run, so a failed push loses nothing and a request never waits for a push service.

**Only pushes can be turned off.** An account chooses for each kind whether it is pushed. The choice is read when the push is sent, and never when the notification is stored, so the list under the bell is always complete.

**Events of one kind that come close together share a notification.** A push waits for a short while where more are likely (two minutes for registrations, ten for passed scores), and what happens meanwhile joins it.

The alternatives were:

- **One notification service for all sites**, in Accounts or a Worker of its own. One bell could list everything, but every service would then depend on it, the events would have to cross origins, and the pushes would all come from a site the person was not using.
- **Pushes without a stored list.** Less to keep, but whoever does not or cannot permit pushes would learn nothing, and a dismissed push would be gone.
- **Turning a kind off altogether.** The list would then have gaps that nobody could explain afterwards.

## Consequences

- People permit pushes once for each service and browser, and each bell counts the notifications of its own service.
- The Scoreboard now tells a player who added them as a rival. Before, adding a rival told nobody.
- A push arrives some minutes after the event: the wait for further events, and up to one run of the schedule.
- Signing out stops the pushes to that browser. A session that merely expires does not, and neither does signing out on another service; the pushes go on until someone turns them off or another account turns them on in that browser.
- The server posts to addresses that browsers send it, so it accepts only the push services of the known browsers. A browser with a push service of its own needs an entry in that list.
- Each service needs a key (`VAPID_KEY`). Without one, the bell works and pushes are not offered. Replacing a key ends every subscription made with it.
