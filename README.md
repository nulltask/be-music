[Japanese version](./README.ja.md)

# Be-Music

Be-Music is an open-source toolkit for BMS and bmson charts. It includes browser and terminal players, online scoreboards, and reusable TypeScript packages for chart processing, gameplay, skins, and UI.

## Features

### Runs anywhere

- Plays in the browser (WebGPU / WebGL, installable as a PWA), with touch play and portrait layouts.
- A terminal player (TUI, also as a single executable) draws BGA images, videos, loading screens and banners with the kitty graphics protocol, and reads left and right Shift separately with the kitty keyboard protocol.
- An embeddable preview / play view fills a window of any aspect ratio.

### One engine, several rule sets

- LR2, beatoraja, DX Mode and plugout judgment, gauges and scoring, switchable on one engine.
- The play options of LR2, beatoraja and DX Mode in one place; options that only transform the chart or the view work under every rule set.
- Seek to any point during AUTO, replay or manual play, and two-player modes (BATTLE / COUPLE / 2P PLAY).

### Skins

- Loads LR2 skins and beatoraja skins (JSON / Lua) as they are.
- Built-in skins: Plain, Native (DOM + Canvas) and Synesthesia, a 3D scene that moves with each frequency band of the music.

### Replays, records and courses

- Plays can be recorded as replays and re-judged under any rule set; the judge is deterministic, so replays can verify scores.
- Replay slots and a viewer for everything the player keeps in the browser.
- Chart fingerprints identify charts by their content rather than their file bytes, including charts with `#RANDOM`.
- LR2 course files, beatoraja's SQL-filtered random courses and NONSTOP courses (one stitched play), with course replays.

### Charts, media and audio

- Drop folders or ZIPs, including mixed chart and LR2 / beatoraja theme drops; large audio and video load on demand.
- Guesses the text encoding of BMS files (Shift_JIS, UTF-8, EUC-JP and more), and writes BMS back keeping the source lines that did not change.
- BGA images and videos, with in-browser transcoding for formats the browser cannot play, and MP4 / WebM recording of a play with WebCodecs.
- Compressor and limiter controls for the key, BGM and master buses; heavy preparation runs on a worker pool.
- Tools for editing charts, converting between BMS, bmson and JSON, and rendering a chart to an audio file.

### Online services

- A Scoreboard built with the player: sending is opt-in, and the Scoreboard decides what it shows. Chart scores and course runs get share cards.
- One account across the player, the Scoreboard and the dashboard, through Be-Music's own OIDC provider; the services run on Cloudflare Workers.

### Open and modular

- Open source under the MIT License.
- Built from reusable packages (`@be-music/*`) for chart parsing and writing, chart models, gameplay, skins and UI. Runtime-neutral chart and engine packages run in browsers and Node; browser UI and Node audio are separate adapters, so applications can choose the parts they need.
- Lit Web Components for player screens, with typed React and Vue wrappers, and a framework-free SDK for writing skins.

## Packages

Each package's README covers its usage, options and compatibility status.

- [`@be-music/chart-source`](./packages/chart-source/README.md): pure IR of BMS/bmson intermediate representation (JSON compatible) dedicated to Be-Music internal processing
- [`@be-music/chart-model`](./packages/chart-model/README.md): chart semantics helper such as beat resolution, event order, long note resolution, etc.
- [`@be-music/shared-utils`](./packages/shared-utils/README.md): Generic utilities reused across all packages, with narrow subpath exports for browser-safe core helpers and Node-facing helpers
- [`@be-music/chart-parser`](./packages/chart-parser/README.md): `.bms` / `.bme` / `.bml` / `.pms` / `.mbm` / `.bmc` / `.bmd` / `.bmson` / `.n2s` / LRX / JSON parser
- [`@be-music/chart-writer`](./packages/chart-writer/README.md): Stringization from JSON to `.bms` / `.bmson`
- [`@be-music/audio-sample`](./packages/audio-sample/README.md) resolves individual chart samples and decodes them to stereo PCM.
- [`@be-music/audio-synth`](./packages/audio-synth/README.md) renders the synthesizer sounds of KaleidBeat `.bmd` charts to PCM with a SoundFont.
- [`@be-music/chart-audio-renderer`](./packages/chart-audio-renderer/README.md): Render the music score and output `.wav` / `.aiff`
- [`@be-music/player-engine`](./packages/player-engine/README.md): Shared rules and playback engine: one play loop (manual, auto, replay), judgment, scoring, gauges and clear lamps, best records, course runs and NONSTOP, the replay format, and the runtime contracts hosts plug into
- [`@be-music/player-node-audio`](./packages/player-node-audio/README.md): Host adapter for Node audio sessions, sample decoding, and PCM output
- [`@be-music/player-terminal`](./packages/player-terminal/README.md): Terminal UI and `bms-player` CLI frontend for autoplay, keyboard play, Music Select, BGA, and SEA builds, plus the `bms-replay` replay re-simulator
- [`@be-music/player-scene-model`](./packages/player-scene-model/README.md): Runtime-neutral scene models — library entries, browsing, play options, play state and results, course views, system sounds — shared by every skin family
- [`@be-music/skin-lr2`](./packages/skin-lr2/README.md): Renderer-independent Lunatic Rave 2 skin parser, asset resolver, and theme loader
- [`@be-music/skin-beatoraja`](./packages/skin-beatoraja/README.md): Renderer-independent beatoraja JSON/Lua skin parser, normalizer, and theme loader
- [`@be-music/player-skin-sdk`](./packages/player-skin-sdk/README.md): Framework-free SDK for writing Be-Music Skins for the browser player
- [`@be-music/player-ui`](./packages/player-ui/README.md), [`@be-music/player-ui-react`](./packages/player-ui-react/README.md), [`@be-music/player-ui-vue`](./packages/player-ui-vue/README.md): Reusable Lit Web Components, with typed React and Vue wrappers
- [`@be-music/player-browser`](./packages/player-browser/README.md): Browser PixiJS runtime: every select, decide, play and result screen as a scene session drawn by a built-in, LR2 or beatoraja family view, behind one host API, plus the audio service, the chart collection, skin loading and gameplay recording
- [`@be-music/app-play`](./packages/app-play/README.md): Private Vite player that wires folder/ZIP drops, LR2/beatoraja themes, the Options dialog and browser playback together, as services behind one scene router
- [`@be-music/app-scoreboard`](./packages/app-scoreboard/README.md): Private Scoreboard API on Cloudflare Workers: replay submission, verification by re-simulation, and rankings
- [`@be-music/app-registry`](./packages/app-registry/README.md): Private Be-Music Registry Worker on Cloudflare Workers: publishers, uploads, releases, catalogs, courses and difficulty tables
- [`@be-music/app-dashboard`](./packages/app-dashboard/README.md): Private service dashboard and the Accounts service: the OIDC provider for sign-in, passkeys, and linked providers
- [`@be-music/worker-play`](./packages/worker-play/README.md): Player delivery Worker for static assets, OIDC sessions, settings, Scoreboard forwarding, and URL/media proxies
- [`@be-music/service-avatar`](./packages/service-avatar/README.md) validates avatar uploads, derives storage keys, and generates default images and handles.
- [`@be-music/registry-schema`](./packages/registry-schema/README.md): Be-Music Registry manifest and catalog types, validator, JSON Schemas, digest and UUID v7
- [`@be-music/service-auth-client`](./packages/service-auth-client/README.md): Shared OIDC client, service sessions, and API token verification
- [`@be-music/service-link-preview`](./packages/service-link-preview/README.md): Link-preview pictures (`og:image`) of the services' pages, laid out as SVG and drawn in a Worker
- [`@be-music/service-notifications`](./packages/service-notifications/README.md): Stored notifications, their page and their Web Push delivery
- [`@be-music/service-web-theme`](./packages/service-web-theme/README.md): Shared service styles and Lit views, with separate client and server entries
- [`@be-music/chart-editor`](./packages/chart-editor/README.md): CLI editor (import/edit/export)

The diagram shows the chart and player layers, including the Scoreboard's engine dependency. The Registry and the other service packages are left out. An arrow points from a package to a package that depends on it; a dependency already reached through another arrow is not drawn again (`@be-music/shared-utils` sits under almost every package). [Architecture — Target architecture](./docs/architecture.md#target-architecture) shows the same layers inside the packages.

```mermaid
flowchart TD
  subgraph data["Data"]
    utils["shared-utils"] --> json["chart-source"] --> chart["chart-model"] --> parser["chart-parser"]
    parser --> chart-writer["chart-writer"]
    parser --> renderer["chart-audio-renderer"]
  end
  subgraph rules["Rules and engine"]
    player["player-engine"]
  end
  subgraph models["Models"]
    scene["player-scene-model"]
    sdk["player-skin-sdk"]
    lr2["skin-lr2"]
    beatoraja["skin-beatoraja"]
  end
  subgraph presentation["Reusable UI"]
    ui["player-ui"]
    wrappers["player-ui-react · player-ui-vue"]
  end

  subgraph hosts["Runtimes and hosts"]
    editor["chart-editor"]
    tui["player-terminal"]
    nodeaudio["player-node-audio"]
    lb["app-scoreboard"]
    dashboard["app-dashboard"]
    web["player-browser"]
    app["app-play"]
  end

  chart-writer --> editor
  parser --> player
  chart --> sample["audio-sample"] --> renderer
  chart --> synth["audio-synth"] --> sample
  synth --> web
  sample --> nodeaudio
  renderer --> tui
  player --> scene
  player --> nodeaudio --> tui
  player --> lb
  avatar["service-avatar"] --> lb
  cards["service-link-preview"] --> lb
  avatar --> dashboard
  scene --> sdk
  scene --> lr2 --> beatoraja
  sdk --> ui --> web
  ui --> wrappers
  sdk --> web
  beatoraja --> web
  web --> app
```

## Required environment

- Node.js `>=26.13.1 <27`
- pnpm workspaces

## Setup

```bash
pnpm install
```

`pnpm run worktree:prune` lists the Git worktrees that are finished, wherever a coding agent or a person created them, and deletes nothing. Run `git fetch` first, then add `--apply` to remove them. A worktree stays when it is locked, was created or committed to within the last day (`--days`), has a process running in it, has uncommitted changes, or is not merged into `origin/devel` (`--base`). It also stays when it holds an ignored file that no build can recreate, such as `.dev.vars`. Branches are never deleted. With `--caches`, the command also clears the Vite and Vitest caches of idle worktrees that stay.

## Build and Verification

```bash
pnpm run clean
pnpm run build
pnpm run check
pnpm run test
```

The toolchain is [Vite+](https://viteplus.dev/) (`vite-plus`), configured from the root `vite.config.ts`. `pnpm run build` runs each workspace's `build` script through the Vite+ task runner (`vp run -r --cache build`) in dependency order, replaying unchanged packages from the task cache; library packages build with `vp pack` (tsdown) from the `pack` block in their `vite.config.ts` and emit the bundle and type definitions (`.d.ts`) together. `pnpm run check` runs formatting, linting, and type checking (Oxfmt, Oxlint, and tsgolint) across the whole workspace in one pass, then checks the file-size budget and the English and Japanese document pairs; `pnpm run format` / `pnpm run lint` / `pnpm run typecheck` run the individual steps. Each package's `tsconfig.json` extends the root `tsconfig.json` and serves both type checking and the build. Installing dependencies also registers a Vite+ pre-commit hook that runs `vp check --fix` on staged files. `pnpm run test:e2e` runs the web player's end-to-end specs (`packages/app-play/e2e/*.spec.ts`) with Playwright, which `pnpm run test` leaves out; see [docs/player-browser.md#browser-verification](docs/player-browser.md#browser-verification).

Run `pnpm exec playwright install chromium` after installing dependencies. Both `pnpm run test` and `pnpm run test:coverage` run the DOM tests in Chromium through Vitest Browser Mode.

### Test coverage

Open the [HTML coverage report](https://test-coverage.be-music.workers.dev/) to browse coverage by file. CI publishes the report from `devel` to a dedicated Cloudflare Worker. A maintainer can also publish a report by selecting **Publish this run's HTML coverage report** when starting CI manually.

For a specific run, open its **Summary** in [GitHub Actions](https://github.com/nulltask/be-music/actions/workflows/ci.yml) for the coverage totals, or download its `test-coverage` artifact for HTML and LCOV. CI keeps these artifacts for 30 days, including when coverage misses a threshold.

To generate the same report locally, run `pnpm run test:coverage` and open `coverage/index.html`.

## Package Releases

In this repository, `Changesets` manages the version and changelog for each package.

```bash
pnpm run changeset
pnpm run release:status
pnpm run release:version
```

- Normal feature PR adds `.changeset/*.md` for the changed package
- When you want to release, run `pnpm run release:version` on `devel` and commit the generated `packages/*/package.json` and `packages/*/CHANGELOG.md` updates together.
- In that state, merging the release PR of `devel -> main` creates a separate GitHub Release for each public package whose version has increased (private packages such as the player and the Scoreboard get none).
- The player SEA executable is built from `@be-music/player-terminal` and attached to the `@be-music/player-terminal` release; `@be-music/chart-audio-renderer` also ships a SEA zip
- The private repository root `package.json` stays at `0.0.0`; releasable versions are tracked in `packages/*/package.json`.
- `scripts/release/changelog.ts` writes the changelog lines: each changeset as `- <commit>: <summary>`, and a package bumped only because its workspace dependencies moved gets one `- Updated dependencies: ...` line listing their new versions.

The tag is created in the format `@be-music/package-name@x.y.z`.

## Specifications

- [Shared utilities](./docs/shared-utils.md)
- [Specification top](./docs/README.md)
- [Architecture](./docs/architecture.md) and the [architecture decisions](./docs/adr/README.md)
- [BMS implementation specification](./docs/bms-spec.md)
- [bmson implementation specification](./docs/bmson-spec.md)
- [Bemuse implementation specification](./docs/bemuse-spec.md)
- [Player implementation specification](./docs/player-spec.md)
- [Terminal player implementation notes](./docs/player-tui.md)
- [Browser player implementation notes](./docs/player-browser.md)
- [Scene models (`@be-music/player-scene-model`)](./docs/scene-model.md)
- [Replay (play history) specification](./docs/replay.md)
- [Courses and dan certification](./docs/course.md)
- [Writing a Be-Music Skin](./docs/be-music-skin.md)
- [LR2 skin implementation notes](./docs/lr2-skin.md)
- [beatoraja skin implementation notes](./docs/beatoraja-skin.md)
- [BMS/bmson intermediate representation (`@be-music/chart-source`) implementation specification](./docs/json-spec.md)
- [Glossary](./docs/glossary.md)

## Command-line tools

The root `package.json` runs each package's CLI and dev server. See the package READMEs for the options.

| Command                                       | Package                                                                       |
| --------------------------------------------- | ----------------------------------------------------------------------------- |
| `pnpm run parse`                              | [`@be-music/chart-parser`](./packages/chart-parser/README.md)                 |
| `pnpm run stringify`                          | [`@be-music/chart-writer`](./packages/chart-writer/README.md)                 |
| `pnpm run audio-render`, `audio-renderer:sea` | [`@be-music/chart-audio-renderer`](./packages/chart-audio-renderer/README.md) |
| `pnpm run editor`                             | [`@be-music/chart-editor`](./packages/chart-editor/README.md)                 |
| `pnpm run player`, `replay`, `player:sea`     | [`@be-music/player-terminal`](./packages/player-terminal/README.md)           |
| `pnpm run player:web`                         | [`@be-music/app-play`](./packages/app-play/README.md)                         |

Deploying the services is described in [Services and environments](./docs/services.md) and in each service package's README.

## Exports Benchmark

```bash
# All packages
pnpm run bench

# Single package (example: parser)
pnpm --filter @be-music/chart-parser run bench

# Aggregate multiple runs
pnpm run bench:aggregate -- --output tmp/bench/head.json tmp/bench/head-runs/*.json

# Compare two revisions and generate Markdown
pnpm run bench:compare -- --head tmp/bench/head.json --base tmp/bench/base.json --output tmp/bench/benchmark.md
```

- snapshot output: `tmp/bench/exports*.json`
- compare output: arbitrary Markdown and summary JSON
- GitHub Actions runs benchmarks only on pushes to `devel` or `main`. A push to `devel` compares the pushed commit with the current `main`. A push to `main` compares the new tip with the previous `main` tip. GitHub Actions posts the report on the pushed commit.
- CI selects packages from the files changed in the push. It skips documentation and `*.test.*` / `*.spec.*` files and measures the full inventory when shared tooling, lockfiles, or root configuration changes. Each case runs for 50 ms after a 25 ms warmup.
- CI measures each revision five times, alternating between them on the same runner to reduce the effect of runner load on the comparison.
- Fast functions are called many times per timed sample (about 50 µs a sample), so cases that take nanoseconds are measured rather than lost in the timer's resolution. Times are reported per call.
- A case counts as a regression or an improvement only when its median changes past the threshold (8% in CI) and the runs of the two sides do not overlap; a change past the threshold with overlapping runs is listed as "within noise".
- On pushes to `devel`, the confirmation run measures only the cases that lost at least 20% of their median ops/s against the same `main` commit. Each case that meets the threshold with non-overlapping runs in both rounds gets its own `perf` issue. A later confirmation updates the summary in the existing open issue for that case.
- Cases marked `ioBound` (they touch the filesystem) are listed apart and never judged, since their time follows the OS cache and the disk.
- The comment leads with the verdict, links the base and head commits, lists the changed packages' cases and new or removed exports, and folds noise, exclusions and run details into collapsible sections.
