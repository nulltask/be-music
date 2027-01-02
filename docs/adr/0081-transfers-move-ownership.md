[Japanese version](./0081-transfers-move-ownership.ja.md)

# 0081: A transfer moves ownership in place, and only when the recipient accepts

## Context

A Track or a Package in the Registry belonged to the Publisher that created it for good. An author who formed a Team, or who registered a work for somebody else, could only take it down and register it again, which gave it new IDs and broke the links, subscriptions, Packages and courses that named the old ones.

Whoever owns a work answers for it: reports, updates and takedowns go to its Publisher. So a work must not appear under somebody who has not agreed to it.

## Decision

**The recipient accepts first.** An offer is a row (`transfers`) that changes nothing. The work moves in the batch that marks the offer as accepted, which checks again that the work can move and that the account may act for the recipient. Several offers can be accepted together, but each is its own batch, so one that cannot move does not stop the others.

**Ownership moves in place.** The batch rewrites the owner of the existing rows, with every revision of a Track, and keeps every ID. What names a work names it by ID, so subscriptions, Packages, courses and play links go on working.

**Redirects follow from the ID.** A track's page has its Publisher in the URL, but the page finds the Track by ID and redirects to its current Publisher. No table of old URLs is kept, and a work that moved several times redirects in one step.

**Packages keep their public entries.** A Package lists another Publisher's Release only with permission. The transfer grants that permission for the Packages of the sender that list the work, and for the sender's works in a Package that moved.

The alternatives were:

- **Move at once, and let the recipient give it back.** Anybody could put a work they should not have registered under somebody else's name.
- **Copy the work to the recipient and redirect the old one.** Two sets of IDs would describe one work, and every reader would have to follow the redirect.
- **Move only the latest revision.** The earlier ones would stay with a Publisher that no longer has the Track, and a takedown would need both.

## Consequences

- The sender cannot undo an accepted transfer. The recipient has to offer the work back.
- A Release Manifest is immutable, so the published ones go on naming the former Publisher, as they do after a rename. The next update names the new one.
- An unlisted Release is listed only in its own Publisher's Packages, so it leaves a Package when only one of the two moves.
- A track with an update in progress cannot move: the update belongs to the sender, who publishes or deletes it first.
