# @be-music/service-avatar

## 0.3.0

### Minor Changes

- 98d4e36: Add `generateHandle`, which makes the handle of a new account from an adjective, a noun and four digits (`happy_note_0427`). Accounts and the Scoreboard share it.
- e53b90d: Export `normalizeHandle`, `normalizeDisplayName` and `DISPLAY_NAME_MAX`, the rules for a player's handle and display name. The Dashboard and the Scoreboard each had a copy, so one could have come to store a name the other refuses.
- f8f5d19: The generated avatar of an account is now a signal flag, a few large straight-edged fields in three colours, instead of a turntable. The new `generatedTeamAvatarSVG` draws a Team's: a flag on a crest, so a Team reads apart from a person by the picture as well as by its outline. `GENERATED_AVATAR_VERSION` changes with it, so caches fetch the new pictures.

### Patch Changes

- 50c9a44: The version in the address of a generated avatar is now `g0`, so browsers fetch the picture again once.
- Updated dependencies: `@be-music/shared-utils@0.10.0`

## 0.2.0

### Minor Changes

- 1f84b5a: The generated avatar is now a turntable: two broken rings around a label, in one of 14 colour sets, instead of a mirrored 5 by 5 grid in one colour. The grid left some accounts an almost empty picture and told accounts apart poorly at small sizes. `GENERATED_AVATAR_VERSION` marks the address of a generated avatar, so caches fetch the new picture.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.9.0`

## 0.1.0

### Minor Changes

- 3386952: Share avatar validation, content-addressed storage keys and default SVG generation between Dashboard and Scoreboard.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.8.1`
