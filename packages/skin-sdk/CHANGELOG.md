# @be-music/skin-sdk

## 0.1.0

### Minor Changes

- add5d2f: Add `@be-music/skin-sdk`, the package be-music skins for the browser player are written against. It imports no rendering framework: the player hands a skin a canvas and plain per-frame data, and the skin draws with whatever it brings (the Canvas 2D API, raw WebGL / WebGPU, PixiJS, three.js, …).
  
  - Skin contract: `BeMusicSkin` and its surface and frame types (gameplay, select, result), `defineBeMusicSkin`, `validateBeMusicSkin`, and `BE_MUSIC_SKIN_API_VERSION`. A skin declares its metadata (id, semantic version, author), the canvas context it wants, optional `setup` / `teardown` hooks for its own renderer, and one `draw` per screen.
  - Stage and layout: `wideStage` and its BGA placement, `resolveGameplayLayout`, `resolveLaneRuns`, the lane geometry the player lays lanes out with (IIDX lane widths, the double-play gap, keyboard modes), and `resolveBeMusicLaneKind`.
  - Play state and sound: judgement words, moments (count-in, combo milestones, the clear line, full combo, combo break), effect levels, the loading caption, and `audioDrive` / `bandLevel` over the `BeMusicAudioFrame` analysis.
  - Song and result facts: the song entry types, select-row facts, result lamp and track rows, plus tabular figure layout and motion helpers.

### Patch Changes

- Updated dependencies [b20fc95]
- Updated dependencies [31888c0]
- Updated dependencies [d5a3d9b]
- Updated dependencies [b20fc95]
- Updated dependencies [e602330]
- Updated dependencies [465ea3b]
- Updated dependencies [face15a]
- Updated dependencies [7406456]
- Updated dependencies [e09a469]
- Updated dependencies [164cad5]
- Updated dependencies [265e69a]
- Updated dependencies [02ed590]
- Updated dependencies [50f4067]
- Updated dependencies [af6e92b]
  - @be-music/chart@0.4.0
  - @be-music/player@0.7.0
  - @be-music/audio-renderer@0.2.4
