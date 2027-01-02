[日本語版](./README.ja.md)

# Architecture decisions

Decisions that shape the code and would be costly to reverse, with why they were taken. The target they add up to is in [Architecture](../architecture.md#target-architecture).

- [Skin families only draw](./0001-skin-families-only-draw.md)
- [A runtime-neutral player-scene-model package](./0002-scene-model-package.md)
- [One play loop with judge strategies](./0003-one-play-loop.md)
- [Course, record and lamp rules live in @be-music/player-engine](./0004-domain-rules-in-player.md)
- [Designed public entry points; breaking changes allowed before 1.0](./0005-public-entry-points.md)
- [The host routes every scene transition through one scene router](./0006-scene-router.md)
- [System sounds share one AudioContext; each play keeps its own](./0007-one-system-audio-context.md)

- [0008: Independent Accounts and OIDC](./0008-accounts-oidc.md)

- [0009: Accounts owns public profiles and avatars](./0009-accounts-profiles.md)

- [Share a bounded worker pool for browser CPU tasks](./0010-browser-task-pool.md)

- [Hosts provide audio implementations](./0011-host-provided-audio.md)

- [Native screens share the scene sessions](./0012-native-skin-screens.md)

- [Reusable player interfaces are Web Components](./0013-player-ui-components.md)

- [Native draws its playfield with canvas components](./0014-native-playfield-components.md)

- [Seek is a play-loop command](./0016-seek-play-loop-command.md)

- [Mixed NONSTOP courses retain source units in the bmson IR](./0017-bmson-nonstop.md)

- [0018: Replay option timeline](./0018-replay-option-timeline.md)

- [0019: Option values name their source](./0019-source-qualified-option-values.md)

- [0020: Player UI elements are headless; themes and skins supply the look](./0020-headless-player-ui.md)

- [0021: A skin's stage may be fluid](./0021-fluid-stage.md)

- [0022: Conditional bmson BGA events follow deterministic chart time](./0022-bmson-bga-events.md)

- [0023: Generic bmson keyboards retain their declared layout](./0023-generic-bmson-keyboards.md)

- [0024: Extended BMS audio effects are prepared before host tempo changes](./0024-extended-bms-audio.md)

- [0025: Chart text follows engine time and judgment effects](./0025-chart-text-playback.md)

- [0026: Record effective chart display operations separately from user settings](./0026-chart-authored-display-options.md)

- [0027: Resolve HDX LONGMODE before preparing notes](./0027-hdx-long-note-modes.md)

- [0028: Make PLAYER header execution an explicit selection](./0028-player-header-selection.md)

- [0029: Keep nonexecuted bmson fields on their normalized nodes](./0029-opaque-bmson-fields.md)

- [0030: Make bmson zero-total recovery an explicit play policy](./0030-bmson-zero-total.md)

- [0031: Classify assists by option source, decide consequences by judge ruleset, and append lamps](./0031-assist-record-policy.md)

- [0032: Execute chart-authored HIDDEN, CHANGE-HS and CRAZY size / wave with Be-Music formulas](./0032-chart-authored-visual-families.md)

- [0033: Chart-authored RANDOM and judgment CRAZY options replace the player's, and are not assists](./0033-chart-authored-gameplay-options.md)

- [0034: Map chart-authored GAMELEVEL and EXTRA onto each ruleset's own gauges](./0034-chart-authored-gauge-options.md)

- [0035: Chart-authored NOTES options convert the chart in the engine, and the fingerprint carries the gameplay options](./0035-chart-authored-notes-options.md)

- [0036: Execute chart-authored M-SUDDEN, the skin-level CRAZY options and the legacy aliases at the playfield level](./0036-chart-authored-skin-level-options.md)

- [0037: Judge a back-spin scratch's tail on a recorded scratch spin](./0037-scratch-spin-input.md)

- [0038: Screens read control buttons, by the skin family's key map](./0038-control-buttons-follow-skin-family.md)

- [0039: Run Accounts in the Dashboard Worker on the Dashboard host](./0039-accounts-in-dashboard.md)

- [0040: Key scratch holds by a recorded input source](./0040-replay-input-sources.md)

- [Treat chart-authored BASE-SPEED as the standard rate](./0041-chart-authored-base-speed.md)

- [0042: Read Nanasi Groove 2 `.n2s` charts as PMS](./0042-nanasi-groove-2-charts.md)
- [0043: Read LRX charts as their own source format](./0043-lrx-charts.md)
- [0044: Judge plugout's rules as a ruleset of their own](./0044-plugout-ruleset.md)
- [0045: Measure the loudness analysis mix with Be-Music's own meter](./0045-own-loudness-meter.md)
- [0046: Share the Registry's document rules in @be-music/registry-schema](./0046-registry-schema-package.md)
- [0047: Read the Registry summary from the Dashboard page in the browser](./0047-dashboard-reads-registry-summary.md)
- [0048: Serve user content from a subdomain of the site](./0048-user-content-subdomain.md)
- [0049: AUTO takes the lanes of a manual play in place](./0049-auto-takeover-of-a-manual-play.md)
- [0050: Share the sign-in state across the site in one cookie](./0050-shared-sign-in-state.md)
- [0051: Skip the upload of a file the Registry holds, on proof of possession](./0051-registry-upload-claims.md)
- [0052: Keep an index of a release's ZIP and make the ZIP when it is read](./0052-registry-archives-made-on-read.md)
- [0053: Store small assets in their delivery bundles](./0053-registry-bundle-slices.md)
- [0054: Record matching replay inputs without changing rankings](./0054-replay-reuse.md)
- [0055: Connect the Registry and the Scoreboard through one typed binding each way](./0055-registry-scoreboard-bindings.md)
- [0056: Search the Registry's lists through FTS5 trigram indexes](./0056-registry-fts5-trigram-search.md)
- [0057: Render `.bmd` sounds to PCM before play, with a default SoundFont served from R2](./0057-bmd-synthesis.md)
- [0058: Arrange the select list by skin family: categories on the built-in screen, the references' trees on LR2 and beatoraja](./0058-select-tree-per-skin-family.md)
- [0059: Name a Registry catalog row by its release and chart, not its manifest digest](./0059-registry-chart-row-id.md)
- [0060: Search the whole library from any folder on the built-in select screen](./0060-built-in-search-whole-library.md)
- [0061: Subscribe to one chart, and ask why something is in the library](./0061-registry-chart-subscriptions.md)
- [0062: Keep a Registry Course by its ID and revision, apart from the player's own courses](./0062-registry-course-storage.md)
- [0063: A judge ruleset never changes a long note's kind](./0063-long-note-kinds.md)
- [0064: Keep favourites apart from the library](./0064-favorites-not-library-membership.md)
- [0065: Offer only "Add to library", with no separate Follow](./0065-add-to-library-without-follow.md)
- [0066: Separate Recent and Favorites by account](./0066-library-owner.md)
- [0067: Name the ruleset that follows That-Which-Must-Not-Be-Named DX Mode](./0067-dx-mode-ruleset.md)
- [0068: Start a play before its chart instead of moving the chart](./0068-play-starts-before-its-chart.md)
- [0069: Render a chart's `#MIDIFILE` before play and sound it from the chart's start](./0069-midi-file-background-sound.md)
- [0070: Play by the newest beatoraja's rules, and record which release's they were](./0070-beatoraja-release-rules.md)
- [0071: Limit handle changes, and release former handles in time](./0071-handle-changes.md)
- [0072: Set every version to 0, and skip data another version wrote](./0072-versions-start-at-zero.md)
- [0073: Play a chart's `#VIDEOFILE` under its images and its `#MOVIE` as its base image](./0073-chart-video-headers.md)
- [0074: Keep each fact of a chart in one place in Be-Music JSON](./0074-be-music-json-layout.md)
- [0075: Refuse a replay that holds a field its reader does not know](./0075-replay-unknown-fields.md)
- [0076: Keep each fact of a play in one place in a replay](./0076-replay-one-place.md)
- [0077: Keep the judge rank of a bmson chart apart in fingerprints](./0077-bmson-judge-rank-in-fingerprints.md)
- [0078: Judge a replay with the judge of the play](./0078-one-judge-for-plays-and-replays.md)
- [0079: Change the permitted uses of a release within its revision](./0079-uses-change-within-a-revision.md)
- [0080: Store notifications in each service, and let accounts turn off only their pushes](./0080-notifications-per-service.md)
- [0081: A transfer moves ownership in place, and only when the recipient accepts](./0081-transfers-move-ownership.md)
- [0082: The Workers draw the pictures of link previews](./0082-link-preview-cards.md)
