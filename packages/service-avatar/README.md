[Japanese version](./README.ja.md)

# @be-music/service-avatar

Dashboard, Scoreboard and Registry share image signature checks, upload limits, content-addressed storage keys and generated SVG avatars. Each service owns its avatar URLs and persistence.

The generated avatar is a turntable whose colours and ring angles come from the account or Team ID, so it stays the same when the handle changes. When you change the drawing, change `GENERATED_AVATAR_VERSION` too: the services put it in the avatar's URL, and caches keep the old picture until the URL changes.
