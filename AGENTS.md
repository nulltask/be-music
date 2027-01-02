# Working in This Repository

- Install with `pnpm install --frozen-lockfile`; a fresh worktree needs its own install.
- Before finishing, run `pnpm run check` and the tests for what you changed (`pnpm exec vp test run <path>`); run `pnpm test` for cross-package changes.
- Leave E2E runs to CI. Adding or editing specs is fine.
- To free disk space, list the finished worktrees with `pnpm run worktree:prune`. Add `--apply`, which deletes them, only when the user asks for it.
- Do not run `vp check --fix` over the whole repository: it rewrites unrelated files. The pre-commit hook fixes staged files.
- Start from `docs/README.md` for specifications and `docs/architecture.md` for the package layers.
- Open pull requests against `devel` and leave merging to the owner unless told to merge that PR.
- Write repository artifacts in English: code comments, commit messages, pull requests, reviews and changesets. Only `*.ja.md` files and Japanese UI strings are in Japanese.
- Reply to the user in the language they are using, including progress notes and questions, whatever language the artifacts are in.

# Naming Rules

- Spell abbreviations in code identifiers and Be-Music's own JSON keys in uppercase (`BeMusicJSON`, `parseBMS`, `backBMP`, `poorBGA`). Keep the first segment of lowerCamelCase lowercase (`bpm`, `bgaMode`, `jsonPath`).
- When abbreviations are consecutive, uppercase only the last one; spell earlier abbreviations as UpperCamelCase segments (`BmsJSON`, `inferBmsLNTypeWhenMissing`). The first segment of lowerCamelCase still starts lowercase (`bmsJSON`).
- Keep abbreviations ending in digits uppercase even when another abbreviation follows (`writeStereoPCM16LE`, `hasUTF8BOM`, `hasUTF16LeBOM`). This exception overrides the consecutive-abbreviation rule for the abbreviation ending in digits; the first segment of lowerCamelCase still starts lowercase (`utf8Bytes`).
- Treat protected proper names as indivisible units and preserve their official capitalization, even next to abbreviations (`LR2BGAElement`, `LR2JSON`, `FFmpegAPI`, `WebGLAPI`). This rule takes precedence over the consecutive-abbreviation rule. Protected names are `FFmpeg`, `LR2`, `WebGL`, `WebGPU`, `WebCodecs`, `WebM`, `WebP`, `LibAV`, `sRGB`, `GitHub`, `SQLite`, `IndexedDB`, `JavaScript`, `TypeScript`, `WebAssembly`, `Pixi`, and `PixiJS`. Ordinary format abbreviations such as `BMS` and `JSON` still follow the consecutive-abbreviation rule (`BmsJSON`).
- At the start of lowerCamelCase, use the conventional leading form of a proper name (`ffmpegQueue`, `lr2Skin`, `webGLContext`, `libavFactory`). Keep the distinctive lowercase prefix of `sRGB` (`sRGBChannelToLinear`). Official short names such as `Pixi` do not need expansion to `PixiJS`.
- Preserve the conventional spellings `Id` / `Ids` and `bmson` / `Bmson` (`chartId`, `sampleIds`, `parseBmson`, `BmsonBGAEvent`).
- Keep keys and spellings required by external specifications (including BMS and bmson), database schemas, external tools, and API contracts unchanged. Translate between external keys and internal names at the boundary.
- Unit symbols and shortened words are not initialisms: keep names such as `durationMs`, `thresholdDb`, `command`, and `exRank` in their conventional form.

# Terminology Rules

- Use [the glossary](docs/glossary.md) as the canonical vocabulary for documentation, source comments, user-facing text, and new internal names. Keep its Japanese counterpart in sync.
- Use `chart` for a playable score and `track` for the musical work. Keep external `song` names unchanged.
- Use `replay` / `Replay` for recorded playback data and verb-led names such as `parseReplay` for operations. Reserve `log` for diagnostic and execution logs.
- Write `bmson` in prose, `replay` for a recorded replay, and `avatar` for a user's profile image. Keep externally required identifiers and format keys unchanged. Rename persisted schema fields through explicit migrations.
- Write the product name `Be-Music` in prose and user-facing text (service names such as `Be-Music Play` and `Be-Music Scoreboard`, and `Be-Music Skin` with a capital S). Keep lowercase `be-music` only for identifiers and machine-read values: package names, domains and URLs, file and format names, custom element and CSS names, OAuth scopes, storage keys and other persisted ids. See [the glossary](docs/glossary.md).

## Writing guidelines

- For English prose, apply `writing-clearly-and-concisely` when available.
- For Japanese prose, apply `natural-japanese` when available.
- Do not translate technical terms unnecessarily.

# Reference Compatibility Rules

- Match the relevant reference implementation's observable behavior. Where applicable references agree or only one defines the behavior, use that behavior as the default.
- Where references differ, preserve each behavior in its corresponding ruleset or source-qualified option when possible. If a shared behavior needs a choice, record which reference Be-Music follows and why. See [ADR 0019](docs/adr/0019-source-qualified-option-values.md).
- Where evidence is incomplete or a reference leaves behavior undefined, document the uncertainty. If Be-Music needs to choose a behavior, keep the choice as narrow as possible and record the reason. Use the [compatibility evidence labels](docs/format-compat.md#13-evidence-labels) to distinguish verified behavior from inference.
- Keep selectable policies, including gauge rules and lane arrangements, available across judge rulesets. A source-qualified selection keeps its source's behavior, including dependent choices such as the gauge ladder, fallback gauge, and course carry. Use LR2 as the baseline and follow beatoraja for extensions it defines. Where a ruleset lacks a concept, explicitly adopt a coherent rule from LR2 or beatoraja and document its source and scope.
- Use the selected ruleset for mutually exclusive judgment rules such as judgment windows. Use LR2 across rulesets for chart progression rules that determine which notes can be judged, including negative BPM and negative STOP.
- Support nanasigroove to honor charts' `#OPTION 774:*` declarations, never at the cost of the LR2 and beatoraja compatible options: a nanasigroove reading must not change, replace, or reinterpret an existing LR2 or beatoraja option's behavior, choices, or replay meaning. Run and record a nanasigroove behavior that no LR2 or beatoraja option matches as its own option or value, and keep it apart in the Options dialog; share a value only when the behaviors are identical.
- Preserve the external meanings of directives and skin IDs. Document Be-Music policies for platform constraints, conversions that lose information, and features that the references do not define.
- A replay must contain the effective note layout, timing and progression facts, inputs, and selected policies needed to generate results under each supported judge ruleset. Reuse recorded chart effects and apply the target's judgment rules and the selected policy sources. Report unsupported legacy combinations explicitly and mark results as truncated when a target would have continued past the recorded end. Test live play against replay re-judging, including cross-ruleset selection and course carry where applicable. Document changes to replay and fingerprint semantics and follow the versioning rules in [ADR 0019](docs/adr/0019-source-qualified-option-values.md) and [Versioning and migration](docs/versioning.md).

# Commit Rules

- Follow Conventional Commits, with the package directory name as the scope (`player-browser`, `app-play`, `skin-lr2`).
- Keep one logical change per commit when possible.
- Append `[ci skip]` to a commit message only when the whole pull request is documentation-only. GitHub reads the last commit, so on a pull request that also changes code it skips CI for the code too.
- Author and commit as `nulltask <nulltask@gmail.com>`, and add no `Co-Authored-By` trailer.

# Branch Naming Rules

- Follow Conventional Branch (https://conventional-branch.github.io/): `<type>/<description>`, e.g. `feature/default-skin-redesign`, `fix/issue-123-gauge-flicker`. Include an issue number when one exists.
- Long-lived branches `main` and `devel` are exempt.

# Pull Request Rules

- Do not prefix pull request titles with `[codex]`.
- Use plain, descriptive pull request titles.
- Do not end pull request descriptions with a "Generated with Claude Code" footer or a session link.

# Changeset Rules

- Add the changeset in the same pull request as the change it describes: a PR with a `feat` / `fix` / `perf` change to a package, or a bump of a public runtime dependency, carries its `.changeset/*.md`. Follow the rules below for which changes need one and how to write it.
- One changeset per package. Putting several packages in a single markdown makes Changesets duplicate the same note into every package's CHANGELOG. For a commit that spans multiple packages, split it into one changeset per package and write each note from that package's own perspective.
- Only write entries that are worth landing in a CHANGELOG:
  - Include: `fix` / `feat` / `perf`, and bumps of public (runtime `dependencies`) packages (e.g. `fflate`, `node-web-audio-api`).
  - Exclude: `devDependencies` dependabot bumps (e.g. `typescript`, `vite-plus`, `wrangler`), tooling-only config changes that do not affect consumers (tsconfig paths, build scripts, bench cases), and WIP / in-progress features.
- Bump level: new export / new subpath / new public API → `minor`; bug fix / internal refactor / dependency bump → `patch`.
- Writing style:
  - Keep each body paragraph on a single unwrapped line.
  - Put each list item on its own line.
  - State what changed and why, concisely; lead with the symptom when the change fixes an observable one.
- Before tidying changesets or releasing, read `.changeset/README.md`.

# User-facing Release Notes

- For every production release, review the changes since the previous release for Dashboard (including Accounts), Play, Registry and Scoreboard. Keep the package changesets and generated CHANGELOGs as well.
- For each service, trace direct and transitive dependencies, including workspace packages and external libraries. Compare package manifests and the lockfile with the previous production release. Review the intervening changelogs, release notes and relevant diffs, including workspace changes that have yet to receive a version bump. Check how the service uses each changed dependency.
- Record each user-visible effect in every affected service’s release notes, even if its own code did not change. Describe the behavior users experienced. Fold fixes made before a feature first shipped into its introduction.
- After `pnpm release:version`, update `packages/app-{dashboard,play,registry,scoreboard}/src/release.ts` for each affected service before opening the release PR. Prepend one entry per version using the app's new `package.json` version and the planned production date in Japan (`YYYY-MM-DD`). Verify both before merging. Preserve the January 1, 2027 Initial Release and earlier entries.
- Give each distinct user-visible change its own item with matching English and Japanese text. Describe what changed in the past tense. For a new feature, add a short explanation of what it does or where to use it. Omit internal maintenance and dependency updates with no visible effect.
- Check that the production footer opens the correct service's history in both languages, newest first, and that preview builds still show the revision.

# Markdown Localization Rules

- Keep English as the canonical `.md` document and Japanese as the `.ja.md` counterpart, except for `AGENTS.md` and `.changeset/README.md`, which remain English only.
- Update both files of a pair in the same change, and link each to the other at the top. `pnpm run check` verifies the pairs, their links and their matching structure.
- Do not add non-changeset Markdown files under `.changeset/` other than `README.md`, because Changesets parses `.md` files in that directory as release entries.

# Documentation Diagram Rules

- Draw diagrams in documentation with Mermaid (` ```mermaid ` fenced blocks). Do not draw ASCII-art or ` ```text ` diagrams; convert an existing one when you edit the section around it.
- Use a diagram where it explains something better than prose.
- Do not hard-code colours or a theme, and do not carry meaning by colour alone, so it reads in GitHub's light and dark modes.
- Check that a diagram renders (e.g. in the GitHub preview or the Mermaid Live Editor) before committing it.
- Keep the diagrams of an English `.md` and its Japanese `.ja.md` in sync: the same structure, with labels translated.

# Web UI Rules

- Use Lit for web application templates and state-driven UI. Render server pages through `@be-music/service-web-theme/server`; keep that entry out of browser bundles. Reuse `@be-music/player-ui` for player components and `@be-music/service-web-theme/client` for shared service components and header views.
- Keep htmx for asynchronous requests, partial navigation, morphs and their fallbacks. Share presentation models where server responses and Lit client views render the same UI.
- Give each renderer ownership of its children. Mount Lit into an empty root, or explicitly transfer a boot placeholder once; do not replace children or move labels out of an active Lit template. Isolate components from htmx with a supported boundary such as Shadow DOM.
- Watch htmx's in-place updates through `watchInPlaceUpdates` of `@be-music/service-web-theme/client`, which refuses an answer without the page's part and keeps each update's state to itself; do not add `htmx:before:request`, `htmx:after:swap` or `htmx:error` listeners that share a variable. Put the server's HTML into a page only through htmx, so its new controls are set up. Turn controls off during an action with `holdControls`, which leaves what the server keeps off alone.
- Localize Lit-owned text and attributes through their bindings. Native DOM operations remain appropriate for host lifecycles, focus, dialogs, file pickers, downloads, canvas drawing, and runtime progress adapters.
- Each stylesheet takes only the Basecoat components it lists, through `scripts/css/basecoat-subset.ts`: `BASECOAT_COMPONENTS` in `packages/service-web-theme/scripts/build-css.ts` (Registry, Dashboard, Accounts), `packages/app-scoreboard/scripts/build-css.ts`, `packages/app-play/scripts/build-basecoat.ts` and `packages/player-ui/scripts/build-css.ts`. A Basecoat class whose component is not listed renders unstyled, so add the component in the same change that starts to use it. Do not import all of Basecoat (`@import 'basecoat-css'`).
- Serve a service's stylesheet as a file named after its content hash and cached as immutable (`SERVICE_STYLESHEET_PATH`, the Scoreboard's `/assets/app.<hash>.css`); do not inline it into pages.

# Testing Rules

- Add tests in the same change that introduces new exported functions, new parser directives, new pure-function helpers, or behavior changes to existing ones. Vitest lives at the workspace root (`pnpm test` runs `vp test run`, which executes the projects listed in the root `vite.config.ts`) and individual packages keep `*.test.ts` next to the source under test.
- Tests are mandatory for: parser additions (e.g. new `#SRC_*` directive), pure helpers / utilities, format / op-table mappings (e.g. clear lamp / rank op resolvers), loader path-resolution rules, and any "given input → expected output" function.
- Tests are optional for: family views and other Pixi code that bind a WebGL context (`packages/player-browser/src/view/`), player-side wiring (`packages/app-play/src/main.ts` and the composition root `app/app.ts`), and integration glue whose only effect is calling already-tested helpers. A scene session uses Pixi only for types, so test it in Node against a fake view. When refactoring a previously-untested view, prefer extracting the logic-heavy parts into pure functions and testing those rather than mocking the renderer.
- When you change a tested helper's behavior, update or add the case that covers the new behavior — never delete an assertion just because it would otherwise fail.
- After a change to what a screen draws, check a screenshot for layout, not only that it runs: baselines of labels and values line up, variable-length text does not overlap its neighbours, frames and grids are closed on every side, and padding is symmetric.

# Benchmark Rules

- When exported functions are added or removed, update benchmarks accordingly (add or delete benchmark cases).
- When a case comes to measure other work under the same key (a larger input, or another path through the function), raise its `revision`; the reports then leave it out instead of filing the change as a regression.
- A package's cases are registered through `scripts/bench/packages/`, usually from `packages/<package>/scripts/exports-cases.ts`, keyed `<package>.<export>`. The benchmark fails when an exported function has no case or a case names a removed export. CI runs it only on pushes to `devel` and `main`, not on pull requests, so check coverage locally before opening one: `pnpm run bench --packages <package> --time 5 --warmup-time 2`.

# Layering and File-Size Rules

- The chart packages, the scene models, the skin state resolvers and the engine's rules stay runtime-neutral: no Node built-in imports and no DOM / Node-only globals. Put runtime-specific code behind an adapter (`PlayerOptions.createAudioSession` and friends, `packages/chart-parser/src/node-file.ts`). `runtimeNeutralSources` in `vite.config.ts` is the authoritative list, and `pnpm run check` enforces it; add a new file that a runtime-neutral barrel gathers to it.
- The judge core, the rulesets, lane arrangement, replay re-judging, the scene models and the skin state resolvers stay deterministic: take time and randomness as inputs, never read `Date` / `performance`, set timers or call `Math.random`. `deterministicJudgeSources` in `vite.config.ts` is the authoritative list.
- In `@be-music/player-browser`, the host API (`host/`, `index.ts`), the scene sessions (`session/`) and the family views (`view/`) sit above every other directory, and the same Oxlint overrides hold the layers apart: a lower layer imports no host, session or view module; a session and a view reach each other and the host only for types; only a session and `runtime/engine-driver.ts` run the engine (the root of `@be-music/player-engine`); and only `runtime/` creates an `AudioContext`, the web player playing through the audio service too. See [Layering](docs/player-browser-scenes.md#layering).
- Keep package source files at or under 1,500 lines; `pnpm run check` enforces it. Split a file that outgrows the budget instead of adding it to the allowlist.
- See `docs/architecture.md` for the engine's judge core and the one play loop around it, and the reasons behind these rules.
- New and moved code follows the target architecture in `docs/architecture.md` ("Target architecture") and the decisions in `docs/adr/`. Record a new decision there when it is hard to reverse, surprising without context, and the result of a real trade-off.
