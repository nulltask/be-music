[Japanese version](./README.ja.md)

# @be-music/service-avatar

Dashboard, Scoreboard and Registry share image signature checks, upload limits, content-addressed storage keys and generated SVG avatars. Each service owns its avatar URLs and persistence.

`generateHandle` gives a new account its handle: an adjective, a noun and four digits (`happy_note_0427`). A handle holds 15 characters at most, so keep adjectives to five letters and nouns to four when you add a word.

`normalizeHandle` and `normalizeDisplayName` check the handle and display name a player types and give their stored form. Accounts and the Scoreboard, in its pages and its server, all check with them.

Accounts and Teams without an upload get a generated avatar. An account's is a signal flag: a few large straight-edged fields in three colours. A Team's is a flag of the same kind on a crest, so it reads apart from a person. The ID decides the design, the turn, the sizes and the colours, so the picture stays the same when the handle or the slug changes. Call `generatedAvatarSVG` with an account ID and `generatedTeamAvatarSVG` with a Team ID.

When you change either drawing, change `GENERATED_AVATAR_VERSION` too: the services put it in the avatar's URL, and caches keep the old picture until the URL changes. Keep crosses out of the flags, because a red cross on white is a protected emblem.
