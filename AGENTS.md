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

- For English prose, apply `writing-clearly-and-concisely`.
- For Japanese prose, apply `natural-japanese`.
- Do not translate technical terms unnecessarily.
- Preserve factual accuracy, nuance, and uncertainty.
- Avoid literal translations and unnatural phrasing.
- Follow language-specific punctuation and typography.
- Keep code, identifiers, URLs, and API names unchanged.
- Adapt tone to the intended audience and document type.

# Reference Compatibility Rules

- Match the relevant reference implementation's observable behavior. Where applicable references agree or only one defines the behavior, use that behavior as the default.
- Where references differ, preserve each behavior in its corresponding ruleset or source-qualified option when possible. If a shared behavior needs a choice, record which reference Be-Music follows and why. See [ADR 0019](docs/adr/0019-source-qualified-option-values.md).
- Where evidence is incomplete or a reference leaves behavior undefined, document the uncertainty. If Be-Music needs to choose a behavior, keep the choice as narrow as possible and record the reason. Use the [compatibility evidence labels](docs/format-compat.md#13-evidence-labels) to distinguish verified behavior from inference.
- Keep selectable policies, including gauge rules and lane arrangements, available across judge rulesets. A source-qualified selection keeps its source's behavior, including dependent choices such as the gauge ladder, fallback gauge, and course carry. Use LR2 as the baseline and follow beatoraja for extensions it defines. Where a ruleset lacks a concept, explicitly adopt a coherent rule from LR2 or beatoraja and document its source and scope.
- Use the selected ruleset for mutually exclusive judgment rules such as judgment windows. Use LR2 across rulesets for chart progression rules that determine which notes can be judged, including negative BPM and negative STOP.
- Support nanasigroove to honor charts' `#OPTION 774:*` declarations, never at the cost of the LR2 and beatoraja compatible options: a nanasigroove reading must not change, replace, or reinterpret an existing LR2 or beatoraja option's behavior, choices, or replay meaning. Run and record a nanasigroove behavior that no LR2 or beatoraja option matches as its own option or value, and keep it apart in the Options dialog; share a value only when the behaviors are identical.
- Preserve the external meanings of directives and skin IDs. Document Be-Music policies for platform constraints, conversions that lose information, and features that the references do not define.
- A replay must contain the effective note layout, timing and progression facts, inputs, and selected policies needed to generate results under each supported judge ruleset. Reuse recorded chart effects and apply the target's judgment rules and the selected policy sources. Report unsupported legacy combinations explicitly and mark results as truncated when a target would have continued past the recorded end. Test live play against replay re-judging, including cross-ruleset selection and course carry where applicable. Document changes to replay and fingerprint semantics and follow the versioning rules in [ADR 0019](docs/adr/0019-source-qualified-option-values.md).

# Commit Rules

- Write commit messages in English.
- Follow Conventional Commits format: `<type>(optional-scope): <subject>`.
- Use clear and concise subjects in the imperative mood.
- Use the package directory name as the scope (`player-browser`, `app-play`, `skin-lr2`), not a former package name such as `player-web` or `player-web-demo`.
- Use `feat:` for new features, `fix:` for bug fixes, `docs:` for documentation-only changes, `refactor:` for non-functional code changes, `perf:` for performance improvements, `test:` for tests, `style:` for formatting-only changes, `ci:` for CI configuration, and `chore:` for maintenance tasks.
- Keep one logical change per commit when possible.
- For documentation-only updates, append `[ci skip]` at the end of the commit message.
- Author and commit as `nulltask <nulltask@gmail.com>`, and add no `Co-Authored-By` trailer.

# Branch Naming Rules

- Follow the Conventional Branch format (https://conventional-branch.github.io/): `<type>/<description>`.
- Use one of these types:
  - `feature/` (or `feat/`) for new features.
  - `bugfix/` (or `fix/`) for bug fixes.
  - `hotfix/` for urgent fixes.
  - `release/` for release preparation (e.g. `release/v1.2.0`).
  - `chore/` for non-code tasks such as dependency, docs, or tooling updates.
- Write the description in lowercase alphanumerics and hyphens (e.g. `feature/default-skin-redesign`). Dots are allowed only for version numbers in `release/` branches.
- Do not use consecutive, leading, or trailing hyphens or dots, and no spaces or other special characters.
- Include an issue number when one exists (e.g. `fix/issue-123-gauge-flicker`).
- Long-lived branches `main` and `devel` are exempt.

# Pull Request Rules

- Do not prefix pull request titles with `[codex]`.
- Use plain, descriptive pull request titles.
- Do not end pull request descriptions with a "Generated with Claude Code" footer or a session link.

# Changeset Rules

- Add the changeset in the same pull request as the change it describes: a PR with a `feat` / `fix` / `perf` change to a package, or a bump of a public runtime dependency, carries its `.changeset/*.md`. Follow the rules below for which changes need one and how to write it.
- Base the unreleased set on the diff from the last release: list candidates with `git log --oneline origin/main..origin/devel`. Skip commits already covered by an existing `.changeset/*.md` and only add entries for the uncovered ones.
- One changeset per package. Putting several packages in a single markdown makes Changesets duplicate the same note into every package's CHANGELOG. For a commit that spans multiple packages, split it into one changeset per package and write each note from that package's own perspective.
- Only write entries that are worth landing in a CHANGELOG:
  - Include: `fix` / `feat` / `perf`, and bumps of public (runtime `dependencies`) packages (e.g. `fflate`, `node-web-audio-api`).
  - Exclude: `devDependencies` dependabot bumps (e.g. `typescript`, `vite-plus`, `wrangler`), tooling-only config changes that do not affect consumers (tsconfig paths, build scripts, bench cases), and WIP / in-progress features.
- Bump level: new export / new subpath / new public API → `minor`; bug fix / internal refactor / dependency bump → `patch`.
- Writing style:
  - Keep each body paragraph on a single unwrapped line.
  - Put each list item on its own line.
  - State what changed and why, concisely; lead with the symptom when the change fixes an observable one.
- Before releasing, tidy the unreleased changesets in a PR to `devel`, so the CHANGELOG states what changed since the last release:
  - Find the last release with `git log origin/main -i --grep='version packages' -1`. A feature whose commit is not an ancestor of that commit is unreleased.
  - Fold a fix of an unreleased feature into the entry that introduces the feature, and state the final behaviour there. Drop an entry that only fixes behaviour that never shipped, and reword an entry that compares with unreleased behaviour ("before", "no longer").
  - Keep a merged entry in the file that introduced the feature: the CHANGELOG cites the commit that added the file.
  - Remove changesets for packages no longer in the workspace; `changeset version` fails on them.
  - Check that `pnpm run release:status` succeeds. To preview the CHANGELOG, run `pnpm run release:version`, read `packages/*/CHANGELOG.md`, and discard the output.
- Releasing: run `pnpm run release:version` on `devel`, commit the generated `packages/*/package.json` and `CHANGELOG.md` together as `chore: version packages`, then merge the `devel -> main` PR to publish. See README "Package Releases".

# Markdown Localization Rules

- Keep English as the canonical `.md` document and Japanese as the `.ja.md` counterpart, except for `AGENTS.md` and `.changeset/README.md`, which remain English only.
- When a Japanese markdown document is translated, move the Japanese source content to the matching `.ja.md` file and keep the translated English content in the original `.md` path.
- Add mutual links at the top of each pair: English files must link to the Japanese file, and Japanese files must link to the English file.
- Keep links within Japanese markdown files pointing to other Japanese markdown files when those counterparts exist.
- Do not add non-changeset Markdown files under `.changeset/` other than `README.md`, because Changesets parses `.md` files in that directory as release entries.
- `pnpm run check` (and the pre-commit hook for staged `.md` files) runs `scripts/lint/markdown-pairs.ts`: it checks the counterparts, the mutual links, the Japanese-to-Japanese links, and that each pair has the same headings, fenced code blocks and tables.

# Documentation Diagram Rules

- Draw diagrams in documentation with Mermaid (` ```mermaid ` fenced blocks). Do not draw ASCII-art or ` ```text ` diagrams; convert an existing one when you edit the section around it.
- Use a diagram wherever it explains something better than prose: data flow and package layering, state machines, the order of events (sequences, timelines), and decision rules. Keep the prose next to it for the details.
- Make the rendered diagram easy to read:
  - Pick the diagram type that matches the content (`flowchart`, `sequenceDiagram`, `stateDiagram-v2`, `classDiagram`, `timeline`, ...).
  - Choose the direction that keeps it compact (`flowchart TD` for pipelines, `LR` for short chains), and avoid very wide or very tall layouts.
  - Keep node and edge labels short; put explanations in the text, not in the boxes.
  - Group related nodes with `subgraph`, and order nodes so edges do not cross where it can be avoided.
  - Keep one diagram to what fits on one screen; split a large one into several focused diagrams.
  - Do not hard-code colours or a theme, and do not carry meaning by colour alone, so it reads in GitHub's light and dark modes.
- Check that a diagram renders (e.g. in the GitHub preview or the Mermaid Live Editor) before committing it.
- Keep the diagrams of an English `.md` and its Japanese `.ja.md` in sync: the same structure, with labels translated.

# Web UI Rules

- Use Lit for web application templates and state-driven UI. Render server pages through `@be-music/service-web-theme/server`; keep that entry out of browser bundles. Reuse `@be-music/player-ui` for player components and `@be-music/service-web-theme/client` for shared service components and header views.
- Keep htmx for asynchronous requests, partial navigation, morphs and their fallbacks. Share presentation models where server responses and Lit client views render the same UI.
- Give each renderer ownership of its children. Mount Lit into an empty root, or explicitly transfer a boot placeholder once; do not replace children or move labels out of an active Lit template. Isolate components from htmx with a supported boundary such as Shadow DOM.
- Localize Lit-owned text and attributes through their bindings. Native DOM operations remain appropriate for host lifecycles, focus, dialogs, file pickers, downloads, canvas drawing, and runtime progress adapters.
- Each stylesheet takes only the Basecoat components it lists, through `scripts/css/basecoat-subset.ts`: `BASECOAT_COMPONENTS` in `packages/service-web-theme/scripts/build-css.ts` (Registry, Dashboard, Accounts), `packages/app-scoreboard/scripts/build-css.ts`, `packages/app-play/scripts/build-basecoat.ts` and `packages/player-ui/scripts/build-css.ts`. A Basecoat class whose component is not listed renders unstyled, so add the component in the same change that starts to use it. Do not import all of Basecoat (`@import 'basecoat-css'`).
- Serve a service's stylesheet as a file named after its content hash and cached as immutable (`SERVICE_STYLESHEET_PATH`, the Scoreboard's `/assets/app.<hash>.css`); do not inline it into pages.

# Testing Rules

- Add tests in the same change that introduces new exported functions, new parser directives, new pure-function helpers, or behavior changes to existing ones. Vitest lives at the workspace root (`pnpm test` runs `vp test run`, which executes the projects listed in the root `vite.config.ts`) and individual packages keep `*.test.ts` next to the source under test.
- Tests are mandatory for: parser additions (e.g. new `#SRC_*` directive), pure helpers / utilities, format / op-table mappings (e.g. clear lamp / rank op resolvers), loader path-resolution rules, and any "given input → expected output" function.
- Tests are optional for: family views and other Pixi code that bind a WebGL context (`packages/player-browser/src/view/`), player-side wiring (`packages/app-play/src/main.ts` and the composition root `app/app.ts`), and integration glue whose only effect is calling already-tested helpers. A scene session uses Pixi only for types, so test it in Node against a fake view. When refactoring a previously-untested view, prefer extracting the logic-heavy parts into pure functions and testing those rather than mocking the renderer.
- When you change a tested helper's behavior, update or add the case that covers the new behavior — never delete an assertion just because it would otherwise fail.

# Benchmark Rules

- When exported functions are added or removed, update benchmarks accordingly (add or delete benchmark cases).
- A package's cases are registered through `scripts/bench/packages/`, usually from `packages/<package>/scripts/exports-cases.ts`, keyed `<package>.<export>`. The benchmark (and the CI job `Benchmark (PR)`) fails when an exported function has no case or a case names a removed export, so check coverage locally with `pnpm run bench --packages <package> --time 5 --warmup-time 2`.

# Layering and File-Size Rules

- `@be-music/chart-model`, `@be-music/chart-source`, `@be-music/chart-parser`, `@be-music/player-scene-model`, `@be-music/skin-lr2`'s `state/`, `@be-music/skin-beatoraja`'s `scene/` and `@be-music/player-engine`'s `core/`, `course/`, `replay/`, `records/` and `ruleset/`, with its entry barrels `src/signals.ts`, `src/lanes.ts` and `src/display.ts` and the root modules they gather (`state-signals.ts`, `playable-notes.ts`, `judging.ts`, `image-resize-algorithm.ts`, `utils.ts`), must stay runtime-neutral: no Node built-in imports and no DOM / Node-only globals. Put runtime-specific code behind an adapter (`PlayerOptions.createAudioSession` and friends, `packages/chart-parser/src/node-file.ts`). `pnpm run check` enforces this through the Oxlint overrides in `vite.config.ts` (`runtimeNeutralSources`); a new file a runtime-neutral barrel gathers goes on that list too.
- The judge core (`packages/player-engine/src/core/judge-*.ts`, `auto-judge-core.ts`), `ruleset/`, `replay/simulate.ts`, `@be-music/player-scene-model` and the LR2 and beatoraja state resolvers (`packages/skin-lr2/src/state/`, `packages/skin-beatoraja/src/scene/`) must stay deterministic: take time and randomness as inputs, never read `Date` / `performance`, set timers or call `Math.random`.
- In `@be-music/player-browser`, the host API (`host/`, `index.ts`), the scene sessions (`session/`) and the family views (`view/`) sit above every other directory, and the same Oxlint overrides hold the layers apart: a lower layer imports no host, session or view module; a session and a view reach each other and the host only for types; only a session and `runtime/engine-driver.ts` run the engine (the root of `@be-music/player-engine`); and only `runtime/` creates an `AudioContext`, the web player playing through the audio service too. See `docs/player-browser.md` ("Layering").
- Keep package source files at or under 1,500 lines. `pnpm run check` runs `scripts/lint/file-size-budget.ts` (also `pnpm run check:file-size`): a file over the budget fails unless it is on the allowlist there, which only warns and is empty now (keep it that way), and a file you bring under the budget must be removed from the allowlist in the same change.
- See `docs/architecture.md` for the engine's judge core and the one play loop around it, and the reasons behind these rules.
- New and moved code follows the target architecture in `docs/architecture.md` ("Target architecture") and the decisions in `docs/adr/`. Record a new decision there when it is hard to reverse, surprising without context, and the result of a real trade-off.
