---
'@be-music/worker-play': patch
---

Keep settings for each signed-in player and the guest separate when Be-Music Play sends its library owner. Reject requests from a page whose session has changed.

Check the page owner before forwarding subscription reads and writes to the Scoreboard.
