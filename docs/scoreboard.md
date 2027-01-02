[Japanese version](./scoreboard.ja.md)

# Scoreboard specification

This specification follows `packages/app-scoreboard/src/`. See the [package README](../packages/app-scoreboard/README.md) for operations and the [generated OpenAPI document](../packages/app-scoreboard/openapi.json) for the API contract.

The Scoreboard is Be-Music's online score ranking — what LR2 and beatoraja call an "IR" (Internet Ranking). This
repository uses "IR" for the JSON intermediate representation (`@be-music/chart-source`), so the ranking is called the
**Scoreboard** everywhere: in code, in docs, and in the UI. Third-party names keep their own spelling (LR2IR, the
beatoraja skin's IR ops).

## 1. Scope

The service verifies chart and course replays and stores results and personal bests under `lr2`, `beatoraja` and `dx`. Be-Music Fingerprints identify charts. Public pages show scores, charts, courses and players, with share images for scores.

The protocol does not guarantee human input. The service does not distribute chart or audio assets.

## 2. Architecture

See [Services](./services.md) for the architecture and authentication data flow.

### 2.1 Runtime and deployment

- **Runtime**: Cloudflare Workers with D1 and R2. There is no plan to leave Cloudflare.
- **Framework**: Hono. The API and the server-rendered pages live in one Worker and share the data-access functions.
- **Package**: `packages/app-scoreboard` (private). It imports `@be-music/player-engine/replay` and `@be-music/chart-model` to
  re-simulate plays and verify fingerprints.
- **Clients**: the web player (`packages/app-play/src/scoreboard.ts`) calls the API with `fetch`. The package exports `AppType` for Hono RPC (`hc<AppType>`), which no client uses yet. `player-terminal` does not call the Scoreboard.
- **Validation**: Valibot through `@hono/standard-validator`.
- **ORM**: Drizzle. drizzle-kit generates SQL migrations into the package. The rows of raw SQL are typed from the schema (`db/rows.ts`). The Better Auth tables they still define serve
  standalone local development only ([ADR 0009](./adr/0009-accounts-profiles.md)).
- **Hosts** (docs/services.md): the Scoreboard serves its pages and API on `scoreboard.be-music.app` (pages at the
  root). The Player Worker (`play`) forwards `/api/*` to it through a Service Binding, except sign-in, the player settings and the library preferences, which it answers itself, so the player's
  requests stay on its own origin. Each app has a host-only OIDC session and forwards API calls with a resource-bound token. Accounts owns authentication in a separate Worker and D1; the Scoreboard stores public profile projections and scores.
- **CI/CD**: the Deploy workflow (`.github/workflows/deploy.yml`) deploys every service on pushes to `main` and
  `devel` (docs/services.md section 2).
- **Migrations run before the deploy**, so every migration must work with the code that is still running
  (expand → switch → contract), which CI checks ([versioning.md section 6](./versioning.md#6-services)). D1 has no rollback.
- **Previews must never reach production data.** The preview Workers bind the preview Scoreboard, and the
  Scoreboard Workers keep their Preview URLs off.
- **Secrets** (`SESSION_SECRET`, and `MODERATOR_SUBS` when set) are set per environment; the sign-in providers' secrets and the signing keys belong to Accounts. Their values live in 1Password; the
  repository holds `op://` references, and a script sets them with `cf` (package README, "Secrets").
- **Configuration and tooling**: the `cf` CLI is the tool (`cloudflare.config.ts`); `cf` builds and serves the
  Workers through the Cloudflare Vite plugin (`vite.config.ts`). Wrangler is not used. No Terraform. `cf` upgrades go through preview first. D1 migrations use the package’s `db:migrate:*` scripts, which call `cf d1 migrations apply` with the database ID from the environment (`scripts/cloudflare/env.ts`, [services.md section 6](./services.md#6-deployment)).

### 2.2 Plan limits

The official deployment uses **Workers Paid**. Self-hosted installations must still check the limits of their chosen plan and runtime.

- **Re-simulation** remains inline. Measure gunzip, `parseReplay` and `rejudgeReplay` under the three rulesets on the regression corpus when changing verification behavior. A play that ends where its gauge empties costs the most: for each ruleset but the played one, `rejudgeReplay` simulates the played ruleset again to find that point.
- **The share cards of plays and course runs are currently drawn in the browser** and uploaded to R2 (section 11). This describes the current implementation, not a requirement imposed by the official plan.

## 3. Authentication and accounts

Accounts owns authentication, profiles and avatars. Scoreboard acts as an OIDC client and API resource server, mapping `(issuer, sub)` to a local player ID. Email does not link accounts. Public profiles are projected for ranking display. [Services](./services.md#3-sign-in) defines the authentication contract.

Accounts supports guests, passkeys and configured Discord/Google providers. Sign-in is required before submission; a guest account is enough. A guest becomes a regular account once it registers a passkey or signs in with or links Discord/Google. Linking a guest to an existing account merges it into that account on the next authenticated request, using signed link claims. Former handles redirect to the current handle. Accounts decides who holds a handle and how long a former one stays reserved ([Services](./services.md#handles)): when it gives one to another account, after the reservation ends or the earlier owner is merged or deleted, the Scoreboard gives it to that account on its next authenticated request, and an earlier owner still listed here takes a generated handle.

A merge (`src/merge-account.ts`) moves what the guest has in one transaction and deletes the guest in the same one, so a merge that fails changes nothing and the next request does it whole:

- its scores, course runs, reports and chart-file claims;
- its suspension, the reports about it and its moderation history (section 12);
- its rivals, after the account's own and up to the limit, and its followers, if the account allows rivals;
- its blocks, which then hold for the account, so a rival on either side of one is dropped;
- its event entries, the earlier entry where both joined;
- its handle and former handles, which become former handles of the account.

Its display name, icon and sign-in methods go with it. Every column that refers to an account has its place in the module, and a test fails for a new one that has none.

Every signed-in request reads the player's profile from Accounts, and an access token is verified with Accounts' keys. When Accounts does not answer within five seconds, or answers with an error or something unusable, the Scoreboard signs nobody in. Pages and API reads that need no account answer as they do signed out. Whatever writes or shows the player's own data answers `503`, `accounts-unavailable` from the API, so a client can tell it from a missing sign-in. A play the player hid answers `404` meanwhile, as it does to anyone else.

## 4. Chart identity

The [Be-Music Fingerprint](./fingerprint-spec.md) `chartFingerprint` identifies the chart across all branches and keys its ranking. `playFingerprint` identifies the selected outcome. A chart file's SHA-256 and MD5 name the chart once they are confirmed (section 7, "Chart files").

`bmfp0` and the result revisions `lr2/0`, `beatoraja/0` and `dx/0` are development definitions. They may change incompatibly. Because the Scoreboard is in public beta, unavoidable circumstances may require us to reset rankings.

## 5. Score submission

### 5.1 What the client sends

The client sends the replay it already records ([replay.md](./replay.md)), gzipped, with the canonical **play
document** of its play fingerprint. It adds the **chart document** only when the server does not know the chart yet.
Both documents are canonical JSON without keysounds, metadata or BGA, so they are small and are not the chart file.

The replay's `recorder` field (application, version, build, engine version, platform) says which software recorded
it. Every submission also carries a `Be-Music-Client` header (`be-music-web/0.5.0 (build 99cebc2c)`)
naming the software that sends it. Both are self-reported: they serve compatibility checks and bug triage, never
trust. The service does not enforce a minimum client version.

The `score` and `course_score` tables also store the submission's `User-Agent` header in `user_agent`, cut to 512
characters, to tell browsers and operating systems apart in bug triage. It is self-reported too, and neither the API
nor the pages show it. It is null for a submission without the header and for plays stored before the column existed.

### 5.2 Sequence

The [package README flowchart](../packages/app-scoreboard/README.md) shows the processing order: authentication and rate limits, input validation, duplicate detection, fingerprint verification, simulation under three rulesets, then R2 and D1 storage.

The submission id identifies the play whoever recorded it and whenever: it hashes the play fingerprint, the ruleset, the gauge of each side, how the play ended, and the time, action and lanes of every input (`identifyPlay`). Other fields are not part of it, so a changed display option or date does not make another play. A play without a press is the exception: it has no input times of its own, so the date it was recorded on (`createdAt`) tells it from the others. Resubmitting the same play from its owner returns the stored result, also when both requests are in progress at once; submission from another account is rejected. Unknown charts require a chart document. R2 writes precede the D1 update. Share images are uploaded through a separate API after the score submission.

### 5.3 Verification layers

- L0 parses the replay (`parseReplay`), refusing a malformed one with `invalid-replay`. Every input must name a source in the replay's input-source table (`play.inputSources`, [`replay.md`](./replay.md#input-sources)), whose entries hold a coarse device class and a normalised label only; a replay recorded before input sources is refused rather than guessed. The table and the sources are stored as submitted. Rankings do not split by device class yet.
- L1 re-simulates inputs instead of trusting the replay’s result cache.
- L2 rejects AUTO and classifies assists. Tempo changes and standalone course stages are stored as unranked; ESC aborts are ranked as failed plays.
- L3 checks that the play document and, on registration, chart document hash to the claimed fingerprints. The play document then also checks the replay's chart gameplay program: `chart.chartPlayOptions` must be the document's `playOptions` narrowed to the play (a course stage leaves out NOTES COPY; a NONSTOP run applies none), or the play is rejected with `chart-play-options-mismatch` ([ADR 0035](./adr/0035-chart-authored-notes-options.md), `src/scores/chart-play-options.ts`). `play.playerChartPlayOptions` must name exactly the options the document's `playOptions` do not declare, so a player's NOTES COPY, which keeps no record, cannot pass for the chart's (#1243).
- L4 holds when chart and play fingerprints are identical, when the play fingerprint is already verified for the chart, or when the play document is an outcome of the chart document's `#RANDOM` / `#SWITCH` branches. The server composes the outcomes from the chart document (`matchChartDocumentOutcome` in `@be-music/chart-model`; the registered document is kept in R2) and compares them with the play document, so a client cannot play notes of its own under the fingerprint of a chart with control flow: a play document that is no outcome is rejected with `play-not-a-chart-outcome`, and a verified outcome is added to the chart's `playFingerprints`. A chart document with more than 256 combinations of branches is searched only among the branches the play document fits; when that does not settle it, or the document has an opaque factor ([fingerprint-spec.md](./fingerprint-spec.md) section 3.6), the play stays at L3.

- L5 compares the replay's `chart` section with the play document (`verifyReplayChart` in `@be-music/player-engine/replay`, called from `src/scores/played-chart.ts`). The re-simulation of L1 judges the inputs against the notes, judge rank and TOTAL the replay itself carries, so without this layer an edited replay could move notes onto its inputs, drop notes or widen the judgment windows under a genuine fingerprint. A replay that differs is rejected with `replay-chart-mismatch`; a course run names the stage in `detail`.

L5 rebuilds each note's time from the document's exact positions, measure lengths, BPM changes, STOP and `#STP`, and compares:

| Replay field          | Must equal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `laneMode`            | The document's `laneMode`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Notes                 | Per source lane (`sourceChannel`), the same count and head times, the type, the end time and the long-note mode. A chart that names no long-note mode may be played in another (beatoraja's LN MODE, a course's constraint). In a NONSTOP play this goes only for the stages where neither the chart nor the course names a mode, and all of their long notes are played in one (section 6.1). The Long Note Override may put a note in another mode if the note names its own (`sourceLNMode`). A long-note modifier may change only what it is defined to: REMOVE and LEGACY take tails away, ADD generates flagged long notes in its mode that end before the lane's next note. A note on a FREE ZONE column of the document's lane mode is `freezone`, which is not scored, and no other note is; their number and times are not compared, because the engine plays several at one time as one. A judged FREE ZONE has the start, end and inner notes the document's objects give it, and no note outside a zone is marked as an inner note |
| Mines                 | The same lanes and times. A potion only where the document has one, with its recovery. An option that adds mines may add among them. REMOVE may take them away, and `play.mines.removed` is the number it took, or a higher one when an option added mines or the chart has `#CONDITIONAL` branches, whose mines the document does not list. Where the play took a branch other than the default, the document's mines from that block on are left out of the comparison with it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `bpmRange`            | The lowest and the highest BPM of the document, or the opening BPM under scroll REMOVE                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `play.scroll.changed` | Under scroll REMOVE, `true` where the document has a BPM change, a STOP or a `#SCROLL` change to take out. A `true` that the document does not show passes: the document snaps values, and the claim only makes the play an assisted one                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `judgeRank`           | The document's `#RANK`, `#DEFEXRANK` or bmson `judge_rank`, and the `#EXRANK` changes. A change to a value the document snaps to the one in force may stand in the replay alone. A bmson replay with a `#RANK` is refused                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `total`               | The document's `#TOTAL` or bmson `total`, or none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Reversal fields       | Absent: a chart that reverses is not compared                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

Times may differ by 100 µs plus 0.002 % of the time, plus the slack the fingerprint's measure-length snapping allows, because the document stores snapped decimal values ([fingerprint-spec.md](./fingerprint-spec.md)). The slack adds up over the measures that have a length of their own: 300 of them allow about 30 ms at the end of a 400-second chart. A stitched NONSTOP chart has that many, so the judged notes of a NONSTOP play must also be at the exact times of the rebuilt chart.

What a modifier did decides the assist class of a play, and with it the board the play ranks on. The notes show most of it: a note names its own tail and mode changes, and they are compared above. A replay states only what its notes can no longer show, and the table compares that with the document too, so a compared replay cannot understate a modifier to stay on the main board. Behind the first `#CONDITIONAL` branch other than the default the document does not have the chart, and that part is not compared.

The table compares the notes of `chart.notes`, but a play of `#CONDITIONAL` blocks is re-judged from `chart.arrangedNotes` and what each block did to them (`changesRecorded`). L5 therefore judges such a replay once as it was played, and the notes in play at the end must be the played notes of `chart.notes`, whichever branches it took. Without this, an edited replay could list every note of the chart and be judged on fewer.

A play that passes is stored as `L5` when it also holds L4. These plays cannot be compared and keep their layer:

- a play with an option that builds another chart: EXTRA NOTE, 7 to 9, BATTLE and its variants, SP TO DP, LR2's ADD NOTES, LOUDNESS, ADD LONGNOTES and EXTRA MODE, and a player's NOTES COPY. All of them rank apart from unassisted plays or are stored unranked. Other assisted plays (AUTO SCRATCH, a judge override) are compared;
- a chart whose NOTES option the play applied ([ADR 0035](./adr/0035-chart-authored-notes-options.md));
- a chart with a negative BPM or STOP, whose progression the document does not fix. Its judge rank and TOTAL are still compared, and so are the notes of a NONSTOP play, whose stitched chart is at hand;
- a play that reversed in a `#CONDITIONAL` branch when the document leaves out its `conditionalReversals`, or when the reversal depends on a nested block the play did not reach. The notes, mines, judge rank and TOTAL are still compared;
- a play that took a branch other than the `#DEFAULT` one of a `#CONDITIONAL` block. The document holds the `#DEFAULT` branches only, so the notes the play brought in from another branch cannot be checked. The rest is compared, but for the notes EXTRA NOTE made in a `#DEFAULT` branch that the play left, and a note may have ended elsewhere than charted (`playedEndTimeUs`) only if a block at or before its end took such a branch.

A NONSTOP run plays a chart no file holds, so it sends no play document. The server compares it in the same way with the document of the chart it rebuilds from the stage charts (section 6.1). That document leaves out the judge rank of each later stage and which long notes a stage gives a mode, so those are compared with the rebuilt chart itself. The run is stored as `L5` when its play passes, and as `L4` when it is one of the plays above.

The document names no format, but only a bmson chart has a `bmson` judge rank in it ([ADR 0077](./adr/0077-bmson-judge-rank-in-fingerprints.md)). A replay of a bmson chart sent for any other chart, or the reverse, is refused, also when the play is one of those above that are not compared further: the rulesets choose the judgment windows by the format.

These gaps remain:

- The layer does not check where a lane arrangement puts a note, the end a long-note modifier generates beyond its bounds, or mine damage.
- A single chart that gives hundreds of measures a length of their own leaves its last notes a tolerance of tens of milliseconds, wide enough to turn a GREAT into a PGREAT.
- The document does not tell a chart that names LN from one that names no long-note mode, so a replay of a single chart can claim any mode for its LNs. A NONSTOP play is held to the rebuilt chart, which tells the two apart.
- A play flagged with an option from the list above escapes the comparison, at the price of leaving the main board.
- The document does not say whether the chart has `#CONDITIONAL` blocks. A forged replay can claim one on any chart, tag notes with it and leave them out of its result; the play is not compared further, and keeps its layer and its board. It can also say that one block moved a note and the next moved it back: only where the notes end is compared.
- A `#RANDOM` outcome the server cannot decide stays at L3.
- What a replay says about the play itself (its tempo, for one) is not checked against a clock.
- No layer distinguishes generated inputs from human input.

A signature made by the client would close none of them, because the client's code and any key in it are public.

**Internal replay reuse observations.** For new submissions with at least eight presses, the Scoreboard records one earlier score ID from another account if the chart or course, branch outcomes, ordered presses and releases, channels and input intervals all match. A constant time shift per stage preserves a match. NONSTOP counts as one stage. Even a 1 µs difference in an interval breaks the match.

A match does not prove reuse. It leaves the API response, verification level, personal bests and rankings unchanged. The existing rejection for an exact duplicate from another account still applies ([ADR 0054](./adr/0054-replay-reuse.md)).

## 6. Scoring rules

**What is sent.** Sending is opt-in: nothing goes to the Scoreboard until the player turns it on. Once it is on, every play is sent except a two-player play (COUPLE/TWO-PLAYER), a fully AUTO play and replay playback (a dropped replay, a replay slot, a course replay); whether a play is shown, and where, is the Scoreboard's decision, not the player's (#788). The player's **Submit when** option narrows this: by default a single play is held back when the browser knows that the Scoreboard has one from the player with at least its EX-SCORE, for the same chart, ruleset and ranking, and **Always** sends every play. Course runs are always sent ([Scoreboard submissions](./player-browser-media.md#scoreboard-submissions)). A play that cannot be delivered, one made offline for example, is kept in the browser and sent later. Partial assists (auto scratch and the like) are sent and ranked apart. A play the Scoreboard stores but does not rank is still sent, with the facts in its replay that classify it (`play.tempo`, `play.course`, the options and assists). A log without both fingerprints is refused because it cannot be verified. Two-player recordings are refused with `two-player`: both player results remain local, and there is no single-player ranking for the combined or partial chart.

A manual play that seeks is practice (`PlayResult.practice`). Its first seek discards the replay recorder, and beatoraja PRACTICE records none, so neither has a replay to send: the web app skips best-record writes, Scoreboard submission and replay auto-save for that result, even if a host supplies replay data alongside it. Seeking a course stage or NONSTOP run also excludes the entire course and every later stage; course results remain available without a replay. Sending practice plays needs their range in the replay, and is left to a later change.

- **Three rulesets.** Every play is re-simulated under `lr2`, `beatoraja` and `dx`, and appears in all
  three rankings. A play under another ruleset of the engine (`plugout`) is accepted and ranked under these three;
  results and bests stored while `plugout` was ranked stay in D1, and the API and the pages leave them out. The ruleset the player actually played (`play.rules.ruleset`) is stored and shown as a mark, and a ranking
  can be filtered to "played under this ruleset" only.
- **Re-judging outcomes** ([ADR 0019](./adr/0019-source-qualified-option-values.md), `rejudgeReplay` in
  [Replays](./replay.md#re-judging-under-another-ruleset)): a ruleset that cannot read the play (a gauge it does not
  define, or CUSTOM JUDGE outside beatoraja) stores no figures and is answered in `notSimulated`
  with the reason. A play that ended where its gauge emptied is judged under another ruleset only up to that point; if
  that ruleset's gauge would have survived, its figures are stored with `outcome: 'truncated'` and, like an unranked
  play, move no personal best and stay out of the rankings and lists. Courses follow the same rules. The page of a play
  or a course run keeps a card for a ruleset without figures and says why, read from the stored gauge and assist flags
  since the reason is not stored (`src/unscored.ts`), and marks truncated figures as unranked.
- **Gauges** map across rulesets as the replay already does (`GROOVE` is beatoraja's `NORMAL`, `DEATH` its
  `HAZARD`, and so on).
- **Assists** are classified by their option's source (`classifyReplayAssists`, [Assist and record policy](./play-options.md#assist-and-record-policy)) and stored with their flags.
  A `light` or `assist` play is ranked separately from unassisted plays. Under each ruleset its lamp is limited by
  that ruleset's rule: EASY at most under `lr2` (no limit when the assist is only D-BATTLE, SP TO DP or EXTRA MODE), LIGHT ASSIST EASY or ASSIST EASY under `beatoraja`, ASSIST EASY under
  `dx`. A `no-save` play (such as BATTLE under `dx` rules, ANY KEY or LR2's ADD NOTES; see
  [Assist and record policy](./play-options.md#assist-and-record-policy)) is stored unranked as `no-save`. Lamps are
  stored by their append-only rank (LIGHT ASSIST EASY is 10) and ordered by the lamp order, not the number.
- **Unranked plays** are stored, simulated under every ruleset and answered with their figures (rank and players 0,
  `unranked` naming why), but they move no personal best and stay out of the rankings, the figures and every list;
  their own page still opens and says why (`score.unranked`). A **course stage** sent on its own is one
  (`course-stage`): a stage starts from the state the previous one left, so it is not a single-chart play; it is ranked
  as part of its course run instead (section 6.1). So is a **play at another tempo** (`tempo`: `play.tempo` other than
  1 at any point): it is practice, as beatoraja's frequency trainer does not save its scores. The multiplier is relative
  to the chart's [BASE-SPEED](./adr/0041-chart-authored-base-speed.md).
  **Failed plays** (the gauge
  emptied) are stored and count as plays. So are **plays given up with ESC** (`play.end`): a play quit mid-way is
  ranked as a failed play under every ruleset, whatever its gauge stood at, as LR2 and beatoraja save one.
- **Plays on a KaleidBeat `.bmd` chart** (`chart.bmd` in the replay) are ranked like any other. KaleidBeat sends none
  of them to its own ranking; the Scoreboard keeps them and marks them instead: a `.bmd` tag in the lists and a chart
  format row in the play's details (`score.bmd`). The client reports the mark; the server cannot check it, since the
  chart fingerprint leaves the keysounds out.
- **Lamps and BP per ruleset** follow each game: under `lr2` a DEATH clear is a NORMAL clear, and migration `0012` rewrote the `lr2` lamps stored before this rule;
  beatoraja gives HAZARD the FULL COMBO lamp when the gauge determines the lamp. DX Mode has no DEATH outside a course: a play is refused, and a replay with a bare DEATH is not re-judged under it. New submissions use the updated beatoraja lamp and previously stored results retain their lamp. Every ruleset counts empty POORs in BP, LR2 included. BP also counts the notes a play never judged because it failed or was given up mid-way, as both games count them (#584); BP stored before that rule stays as it was.
  The lamp and BP come from the rules every client uses (`resolveRulesetResultLamp` and `resolveRulesetResultMissCount` in `@be-music/player-engine/replay`, `resolveClearLamp` and `resolveMissCount` in `@be-music/player-engine/ruleset`): a full combo needs every note judged GOOD or better, so a chart without notes takes its gauge's lamp. Lamps are stored as their rank (`clearLampRank`): 1 FAILED, 2 ASSIST EASY, 3 EASY, 4 NORMAL, 5 HARD, 6 EX HARD, 7 FULL COMBO, 8 PERFECT, 9 MAX.
- **Personal bests, beatoraja style**: the best EX score, the best clear lamp and the fewest misses are kept separately,
  each pointing at the score that set it, so each best identifies its score and replay. Misses count for every
  play, cleared, failed or given up.
- **Score history**: every submission is kept, which gives progress graphs and "most improved" lists for free.
- **Hidden plays**: a player can hide one of their plays (`PATCH /api/v0/scores/:id`) and show it again. A hidden play
  is kept but leaves the rankings, the personal bests (recomputed from the plays still shown), the figures and every list,
  and only its player can open it. Moderators can also open a play that moderation hid ([§12](#12-moderation)).
- **Which plays count**: counts of plays, players and dates leave out hidden plays and plays stored without ranking.
  Whatever compares scores or lamps (rankings, personal bests, a play's earlier best, events, rival lists, the lists of
  the latest plays) also leaves out a result with an `outcome` under its ruleset (`truncated`) and one judged by an
  earlier revision of the ruleset ([Versioning](./versioning.md#3-plays-and-charts)), though the play itself still
  counts and its page shows the figures. A guest's plays with such a result move in a merge like any other, and set no
  best of the account. The latest plays and course runs show a player their own hidden ones. Every query
  takes the rule from `src/counted-plays.ts`.
- **Score rate and DJ LEVEL**: a score is measured against its own result's judgments, two EX points each. A charge note
  is judged twice, so `chart.note_count`, which counts it once, is not that number, and results of one chart can differ
  where it leaves the long-note mode to the player. Where several players are measured together (an event's maximum,
  the 1% of the rival and near lists), the number is that of the best unassisted EX score on the chart under the
  ruleset, which no personal best exceeds, or the chart's note count until there is one (`src/judgment-count.ts`). The
  API gives it as `judgmentCount` beside the chart's `noteCount`.
- **Sorting**: chart rankings use best EX score, then achievement time and handle.
- **Ties** share a rank (1, 1, 3). Within a tie the earlier achievement is listed first, but the rank number is the same
  .

### 6.1 Course rankings

A course run (a dan course, an expert or nonstop course, a beatoraja course or a table's course) is ranked as one run,
with its own rankings per ruleset, and never as single-chart plays.

- **Course identity.** A course is keyed by its **course fingerprint** (`bmcourse0:<sha256>`,
  `computeCourseFingerprint` in `@be-music/player-engine/replay`): its kind, its constraints (normalized and sorted) and its
  stages' chart fingerprints in order, and for a NONSTOP course its connections and placement mode, which decide the
  stitched chart. The name and trophies are left out, so the same course read from a `.lr2crs`,
  a beatoraja course file or a table shares one board whenever its charts match. A random course is keyed by the
  stages it drew. A failed run is keyed too: the course replay carries the chart fingerprint of every stage it never
  reached ([replay.md](./replay.md#course-replays)).
- **What the client sends.** The course replay (`be-music-course-replay`), gzipped, with the play document (and,
  for a chart the server does not know yet, the chart document) of each stage it played, to
  `POST /api/v0/course-scores`. It adds the **stage chart** (`stageCharts`: the parsed chart as loaded, `#RANDOM` still
  in, whether it is a `.pms` file, and `pedal` when its file or folder name marks channel `17` as a foot pedal) of every stage the server rebuilds itself: each stage the run never reached,
  and every stage of a NONSTOP run (which sends no documents). Fingerprint documents cannot give a stage's note count
  or be stitched, so these stages need the chart itself; the server only reads it to verify the run and never stores
  it. The idempotency, rate limit, sign-in and size limits are those of single plays; the submission id hashes the
  course fingerprint and each played stage as a single play's id does (a NONSTOP run: its stitched play).
- **Verification.** Every played stage passes the checks of a single play (sections 5.2 and 5.3: auto play refused, fingerprint documents, chart registration, outcome composition); being a course stage is what it must
  be here, not a reason to refuse it. The stages must be judged under one ruleset, play under the course's constraints
  (its gauge set and judge constraint, and a lane option the course allows), and carry in exactly what the previous
  stage left once re-simulated (gauge, course combo and course max combo; the first stage carries in nothing). The run
  is re-simulated under `lr2`, `beatoraja` and `dx` with `rejudgeCourseReplay`; the client's cached results are
  ignored.
- **Unreached stages.** Their notes count as BP, so their note counts must not be the client's word. Every unreached
  stage's chart is required (`stage-chart-required`), must hash to the chart fingerprint the log names for the stage
  (`stage-chart-fingerprint-mismatch`; this also keys the course), and must give, through the client's own helper
  `resolveChartRulesetFacts`, the facts the log claims for it — its note tallies, long-note mode, lane mode and format
  (`course-stage-facts-mismatch`). The rule is the same whether the server knows the chart or not: it keeps fingerprint
  documents, not charts, and a document cannot be counted the way the engine counts notes. A client from before foot
  pedals and `#4K` / `#6K` / `#8K` keyboards hashes such a chart differently, so its run is refused with
  `stage-chart-fingerprint-mismatch` when one is an unreached stage or a NONSTOP stage; updating the client is enough.
- **Failed and abandoned runs.** A run that failed a stage is stored and ranked like a failed play: its unreached
  stages' notes count as BP. A run with a stage given up with ESC (`play.end`) is a failed run too, as LR2 records
  it, whatever its gauge: the rest of that stage and the unreached stages count as BP. LR2's course gauge goes on to the
  next stage while it holds, so the stage given up may be any stage of the run. Each ruleset re-judges the run by its own
  rule: where its course ends on the stage given up, the result counts the stages up to there; where it would have gone
  on past the last stage played, the result is stored as `truncated` instead. A stage played after one that ended the
  run under the ruleset it was played with is refused as `course-carry-in-mismatch`, and a run that stopped early
  though its last stage played neither failed nor was given up is refused as `aborted`.
- **Runs at another tempo are not ranked.** A course may be played at another tempo, as a single chart may, and the
  run is then stored unranked as `tempo` (any stage; for a NONSTOP run, its stitched play), like a single play at
  another tempo: it moves no course best and stays out of the course rankings and every list.
- **Unreleased courses are not ranked.** A course with beatoraja's `release: false`, which a drawn random course and a
  course made in the course maker also have, is recorded so in the course log (`course.release: false`), and its runs
  are stored unranked as `unreleased`, as beatoraja keeps them off IR.
- **Assisted runs are not ranked.** A run with any assisted stage (any assist class but `none`) is stored unranked as
  `assist`: LR2 saves no stage with an assist on, and beatoraja saves no assisted course.
- **NONSTOP runs.** A NONSTOP course is played as one stitched chart, and that play (`nonstop.replay`) is what is
  judged and ranked. The server rebuilds the stitched chart from the stage charts exactly as the client built it: both
  take the same deterministic pipeline (`prepareNonstopCourse` in `@be-music/player-engine/course`, see
  [Courses and dan certification](./course.md#nonstop-courses)). Each stage chart must hash to its stage's chart
  fingerprint, is resolved with the `#RANDOM` draws its stage recorded (`nonstop.stages[].randomDraws`), gets the
  course's long-note constraint, and the stages are stitched with the recorded connections, placement and stitching
  rules (`nonstop.stitch`; a run stitched by rules the server does not have is `invalid-replay`). The
  stitched play must have been recorded on that chart — its play fingerprint is the rebuilt chart's
  (`nonstop-chart-mismatch`), and the notes, judge ranks and TOTAL it carries are that chart's
  (`replay-chart-mismatch`, L5 in section 5.3) — and the stage map must be the rebuilt one (`resolveNonstopRun`): the
  stage placements, the stage of every note, and the number of stages the play reached (`nonstop-stage-mismatch`). The
  stitched play must pass the single-play eligibility check and play under the course's constraints. It is one play
  from its start, so a carry-in or the note counts of another gauge in it are refused (`course-carry-in-mismatch`). It is
  re-simulated under every ruleset, and a play given up with ESC is a failed run. The run is ranked under the course
  fingerprint, like any course run. A NONSTOP run registers no stage charts: its cut-out stages carry the stitched
  play's judge rank and TOTAL, not their charts' own.
- **Figures and bests.** Per ruleset: EX score, lamp (the course lamp on the chart lamp scale), BP, course max combo,
  stages reached and trophy, and each reached stage's own figures (EX score, notes, BP, max combo, judgments, the gauge
  it handed on, cleared or not), which the run page breaks the run down by. Bests are kept beatoraja style, as for
  charts (best EX score, best lamp, fewest BP, each pointing at its run). A course run creates no
  chart scores and no chart bests.
- **Trophy best.** The best trophy is kept with the other bests, pointing at the run that earned it. A course
  definition lists its trophies easiest first and the run earns the last one it qualifies for, so each run's trophy is
  stored with its place in that list (`trophy_rank`, 1 for the first, 0 for none) and a strictly higher place replaces
  the best; a tie keeps the earlier run. The name and the trophies are not part of the course fingerprint, so two
  definitions of one course could list different trophies: their places are compared as they are.
- **Hidden runs.** A player can hide one of their course runs (`PATCH /api/v0/course-scores/:id`) and show it again,
  as a play. A hidden run is kept but leaves the course rankings, the bests (recomputed from the runs still shown,
  the trophy best included), the figures and every list, and only its player can open it or its replay.
  Moderators can also open a run that moderation hid, and its replay.
- **Replays.** `GET /api/v0/course-scores/:id/replay` answers the stored course replay, gzip-compressed as it is
  kept. Course runs have no replay setting of their own: anyone reads a shown run's log, only its player a hidden
  run's, and moderators one that moderation hid. Since a run can be hidden later, a cache asks again before it answers with a shown run's replay, as with a
  play's.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant A as Scoreboard Worker
    participant D as D1
    participant R as R2

    C->>A: POST /api/v0/course-scores (gzip)<br/>course replay + documents per played stage<br/>+ unreached stage charts
    A->>A: checkCourseReplayEligibility<br/>(auto, fingerprints, one run)
    A->>D: submission id already stored?
    loop each played stage
        A->>A: play document hashes to playFingerprint (L3)<br/>and matches chart.chartPlayOptions
        A->>D: chart known? else 409 chart-document-required
    end
    loop each unreached stage
        A->>A: chart hashes to its chartFingerprint
        A->>A: resolveChartRulesetFacts == the logged facts
    end
    A->>A: rejudgeCourseReplay under lr2, beatoraja, dx
    A->>A: constraints, carry-in, failed vs given up<br/>(on the played ruleset's result)
    A->>R: PUT course replay, new chart documents
    A->>D: batch: charts, course, course score + results, course bests
    A-->>C: 201 { courseScoreId, courseFingerprint, results, notSimulated?, unranked? }
```

A NONSTOP run takes the place of the stage loops with one rebuild of its stitched chart:

```mermaid
flowchart TD
  charts["stage charts"] --> fp{"each hashes to its<br/>chartFingerprint?"}
  fp -->|yes| prepare
  subgraph prepare["prepareNonstopCourse"]
    resolve["resolve with<br/>the recorded draws"] --> ln["long-note constraint"]
    ln --> stitch["stitch: connections,<br/>placement, stitch"]
  end
  prepare --> same{"play fingerprint ==<br/>nonstop.replay's?"}
  same -->|yes| facts{"notes, judge ranks, TOTAL ==<br/>the rebuilt chart's?"}
  facts -->|yes| map{"stage map ==<br/>resolveNonstopRun's?"}
  map -->|yes| sim["simulateCourseReplay<br/>on the stitched play"]
  fp -->|no| refuse["422"]
  same -->|no| refuse
  facts -->|no| refuse
  map -->|no| refuse
```

## 7. Data model (D1)

The D1 source of truth is [`src/db/schema.ts`](../packages/app-scoreboard/src/db/schema.ts). It stores charts, chart files and chartsets; scores and per-ruleset results; personal bests; courses and their results; rivals and blocks; difficulty tables and their entries; events, their charts and their entries; and local user, public-profile and OIDC mappings. Accounts ownership follows [Services](./services.md).

The `score` and `course_score` tables store the hash in `input_signature`. To review matches, filter either table by `matching_score_id IS NOT NULL`. Deleting a referenced score clears the link. Scores submitted before the migration do not participate.

- Ranking queries use an index on `best_score (chart_fingerprint, ruleset, assisted, best_ex)`.
- **Personal bests** (`best_score`, `course_best_score`) follow from the stored plays and runs, and only
  `recomputeBests` (`src/scoring/bests.ts`) writes them. Every change that can move a best (submitting, hiding, showing,
  holding, merging accounts) recomputes the bests it touches in the same D1 batch, after the change, so the two are
  stored together or not at all. A new change of that kind does the same.
- A chart is **listed publicly** once two players who are not guests have played it (guest accounts cost nothing,
  so they do not count), or once it appears in a difficulty table the Scoreboard follows. A play counts while it holds a
  best, so `recomputeBests` lists the chart in the same batch, and showing a hidden play again lists it like a new play
  does. A listed chart stays listed. Until then nobody learns that someone else played it: its ranking, its player and
  play counts, the place of a play in the lists of latest plays and the ranks the API answers, the answer to a
  submission among them, tell each player of their own plays alone. Only a player with a record on it learns of their
  rivals' (section 9). Every query that counts or names a chart's players takes its condition from
  `src/told-plays.ts`, and `src/unlisted-charts.test.ts` asks every route before and after another player plays such a
  chart: a new route has to be added to it.
- **Difficulty tables** (`difficulty_table`, `difficulty_table_entry`) hold the tables the Scoreboard follows, for the
  progress pages (section 10). The fixed list in `src/tables/sources.ts` matches the web player's default course
  tables; besides it, the Scoreboard follows every table Be-Music Registry publishes, under the id `registry-{slug}`
  (section 10, "Be-Music Registry"). Players do not add tables.
  - The hourly Cron Trigger reads one table again when its entries are a day old: the table's page, the header its
    `bmstable` meta names (`name`, `symbol`, `level_order`) and the chart list behind `data_url`. Calls identify the
    Scoreboard in their `User-Agent`. A table that cannot be read keeps its entries and records the error.
  - An entry names a chart by its file MD5 and, where the table gives one, SHA-256. It joins a chart through the
    confirmed chart files, the SHA-256 first. On a player's own progress, an entry whose file is not confirmed joins the
    chart that player reported the file as. Any other entry counts as not played.
  - Storing a table lists the provisional charts it names; a chart's own submission checks the tables too.
- **Chart files** (`confirmed_chart_file`, `chart_file_claim`): a replay reports the SHA-256 and MD5 of the file it was played
  from, and the server, which never receives the file, cannot check them. Each report is stored as that player's claim,
  one chart for each file, the latest. A file is **confirmed** to be a chart in one of two ways:
  - Two players who are not guests claim it. When players disagree, the chart most of them claim has the file, and an
    even split changes nothing.
  - The Registry has read the file: one a published Release delivers, or one identified for a Course or a table. Its
    answer overrides the players', so identifying the file on the Registry also corrects a wrong one. The Scoreboard
    asks it (`RegistryLibrary.chartFiles`) after a submission and once an hour. It asks again after a week about a file
    the Registry did not know, and about one the Registry confirmed while a player claims another chart for it, as
    happens when the chart's fingerprint has changed. A new claim is asked about without that wait, and a file whose
    claims all agree with the Registry is not asked about again. A file the Registry confirmed moves only when the
    Registry names another chart: the players' claims alone do not move it, nor does an answer that names no chart or
    several.

  Only confirmed files list a chart through a difficulty table, look its work up on BMS Search, answer the Registry, and
  show on the chart's page. A player also sees their own claims there. A guest's claims count once the guest has an
  account, and move with the account when it is merged.

- **Chartsets** group the charts of one work: the original package's charts and the add-ons (差分). The grouping
  comes from BMS Search (https://bmssearch.net), whose maintainers file each chart, by its file SHA-256 or MD5, under a
  work by hand. `chartset.id` is BMS Search's id for the work; `chart.chartset_id` and `chart.pack_type` (original or
  add-on) hold the answer, `chart.chartset_checked_at` says when BMS Search last answered, and
  `chart.chartset_asked_at` when it was last asked, answered or not.
  - A chart seen for the first time is looked up right after its submission (`waitUntil`), and again once a file of it
    is confirmed. A chart without a confirmed file is not looked up and stays where it is filed.
  - An hourly Cron Trigger asks about up to 20 charts. Due are the unchecked charts, unlinked charts a week after their
    last answer and linked charts a month after theirs, since a link may be added or changed. The chart never asked about
    or asked longest ago goes first. When BMS Search cannot answer about a chart, it stays due but goes behind the others.
  - A chart BMS Search does not know, or has not linked, stays on its own. Calls identify the Scoreboard in their
    `User-Agent`.
- R2 stores single and course replays and canonical chart documents as gzip-compressed JSON (`Content-Encoding: gzip`). Score share images stay uncompressed. Download authorization is enforced by the replay routes. Replays stored before may hold the chart's path on the player's disk (`play.native.chartPath`), which is not served; a submission that holds one is refused, as any with an unknown field is. Ghosts have no storage of their own: a ghost plays a stored replay (section 9).

## 8. API (`/api/v0`)

The request Valibot schemas generate OpenAPI 3.1. Only deployments with `ENABLE_PUBLIC_API=true` serve it at `GET /api/v0/openapi.json` and `/api-reference`. The committed [`openapi.json`](../packages/app-scoreboard/openapi.json) is the contract between the Scoreboard and Be-Music Play, which are deployed apart: each route's answer is checked against its response schema by type (`Answer` in `src/api/schemas.ts`), and `scoreboard-answers.test.ts` of `app-play` fails when the player asks for a route or reads a field the document does not have. A route without `describeRoute` fails `openapi.test.ts`, so the document leaves none out. `scoreboard-summary.test.ts` of `app-dashboard` ties the Dashboard's card to the type `GET /me/summary` answers by. Paths below are relative to `/api/v0`.

| Method                   | Path                                         |
| ------------------------ | -------------------------------------------- |
| `GET` / `PATCH`          | `/me`                                        |
| `PUT` / `DELETE`         | `/me/avatar`                                 |
| `GET`                    | `/me/summary`                                |
| `GET` / `PATCH`          | `/me/rivals`                                 |
| `PUT` / `DELETE`         | `/me/rivals/{handle}`                        |
| `GET`                    | `/me/rivals/{handle}/charts`                 |
| `GET`                    | `/me/near`                                   |
| `GET`                    | `/me/overtaken`                              |
| `GET`                    | `/me/blocks`                                 |
| `PUT` / `DELETE`         | `/me/blocks/{handle}`                        |
| `GET`                    | `/me/events`                                 |
| `POST`                   | `/events`                                    |
| `GET` / `DELETE`         | `/events/{id}`                               |
| `PUT` / `DELETE`         | `/events/{id}/entry`                         |
| `POST`                   | `/scores`                                    |
| `GET` / `PATCH`          | `/scores/{id}`                               |
| `PUT`                    | `/scores/{id}/card`                          |
| `GET`                    | `/scores/{id}/replay`                        |
| `POST`                   | `/charts/offers`                             |
| `POST`                   | `/charts/summaries`                          |
| `GET`                    | `/charts/{chartFingerprint}/opponents`       |
| `GET`                    | `/charts/{chartFingerprint}/scoreboard`      |
| `GET`                    | `/charts/{chartFingerprint}/scoreboard/me`   |
| `POST` / `GET`           | `/course-scores`                             |
| `GET` / `PATCH`          | `/course-scores/{id}`                        |
| `GET`                    | `/course-scores/{id}/replay`                 |
| `PUT`                    | `/course-scores/{id}/card`                   |
| `GET`                    | `/tables`                                    |
| `GET`                    | `/library/subscriptions`                     |
| `GET` / `PUT` / `DELETE` | `/library/subscriptions/{type}/{id}`         |
| `GET`                    | `/library/contains`                          |
| `GET`                    | `/players/{handle}/tables/{tableId}`         |
| `GET`                    | `/courses/{courseFingerprint}`               |
| `GET`                    | `/courses/{courseFingerprint}/scoreboard`    |
| `GET`                    | `/courses/{courseFingerprint}/scoreboard/me` |

`PATCH /me` and `/me/avatar` edit the profile in standalone local development only: with Accounts configured, they answer `409` `managed-by-accounts` with the address to edit it at (`manageURL`). The `/library/*` routes forward the account's Registry subscriptions to the Registry (package README).

`GET /me/summary` gives the signed-in Accounts account's totals for the Dashboard's Scoreboard card. Like the Registry's summary ([ADR 0047](./adr/0047-dashboard-reads-registry-summary.md)), it answers the Accounts issuer's origin, and only that origin, with CORS and credentials, a `401` included, and names its account (`accountId`) so the Dashboard shows it only to that account. `v0` is a development API and may change incompatibly. Unknown `/api/*` paths return `404` and `{"error":"not-found"}`. A route that needs a session answers `401` `sign-in-required` without one, and `503` `accounts-unavailable` while Accounts cannot confirm the one it was sent ([section 3](#3-authentication-and-accounts)). `/api/auth/*` is the unversioned OIDC session endpoint. Submissions use `SUBMIT_LIMITER` keyed by user ID; exceeding it returns `429` with `Retry-After: 60`. The web player's chart lists (`/me/rivals/{handle}/charts`, `/me/near`, `/me/overtaken`, `/charts/{chartFingerprint}/opponents`, `/charts/offers`, `/charts/summaries`) use a limit of their own, `LIST_LIMITER`, keyed by user ID or, signed out, by address, and answer `429` the same way. `cloudflare.config.ts` defines the configured limits.

## 9. Rivals, targets and ghosts

A player follows other players as **rivals** and plays against their bests: the rivals' scores are a score target, and a rival's replay is a ghost. The web player builds targets and ghosts from the ranking and replay APIs (section 8).

- **Rivals** are one-way and need no approval; the rival is notified ([section 9.2](#92-notifications)) (`rival`, `src/rivals.ts`). A player sees, on `/rivals` and nowhere else, the players who have them as a rival (`listFollowers`), so they can add one back or block one; nobody else sees who follows whom.
  - `PUT` / `DELETE /me/rivals/{handle}` adds and removes one; `GET /me/rivals` lists them with the limit (`RIVAL_LIMIT`, 100 by default). A guest account can have rivals and be one.
  - The rivals are in the order the player sets (`rival.position`); a new rival goes last. `PATCH /me/rivals` with `order`, every rival's handle once, sets it: a handle that is not a rival or is named twice answers `400 invalid-rival-order`, and a list that leaves a rival out (one added since it was read) `409 rival-order-stale`. The `RIVAL_<n>` targets read the n-th.
  - A player controls who follows them. `PATCH /me/rivals` with `allowRivals: false` (`profile.allow_rivals`) stops new followers and drops the existing ones. `PUT /me/blocks/{handle}` (`rival_block`) does the same for one player. Adding a player who does not allow it and one who blocks the caller both answer `403 rivals-not-allowed`, so a block does not show.
  - `rivals=1` on a chart's or a course's ranking keeps only the caller's rivals, guests among them included, ranked among themselves; the caller is left out. It needs a session (`401` without one).
  - `GET /me/rivals/{handle}/charts` lists the charts a player and one of their rivals are compared on (`src/rival-charts.ts`), from both players' unassisted bests under one ruleset. `view` picks the list: `behind` (the rival's EX score is higher; the smallest gap as a share of the maximum first), `close` (the gap is within 1% of the maximum, whoever leads; the smallest first, and lost charts first at the same gap), `rival-cleared` (the rival cleared the chart and the player has not; the rival's newest lamp first) or `recent` (the rival's plays, newest first, each chart once). Hidden, moderated and unranked plays count nowhere. A provisional chart is listed only for a player with a record on it, since nobody else may learn of it. A handle that is not, or is no longer, a rival answers `404` without saying why.
  - `GET /me/overtaken` lists the charts on which a rival passed the player (`src/overtaken.ts`): the rival leads now, and their first play above the player's present best came after the player set it, in the last 30 days. A chart the rival has led all along is not listed, and one the player leads or ties again leaves the list. Each chart is listed once, the latest passing first, with the rival who has the best EX score of those who passed. It counts the same plays as the lists above.
  - `GET /me/near` lists the charts on which the player is just short of a goal (`src/near.ts`): a clear, where a failed play on a recovery gauge reached the end within 10 points of the gauge's clear border, or the place above, within 1% of the maximum EX score. The border is the engine's own for the gauge the play ended on (`resolveGaugeClearPercent`). Each chart is listed once, a clear before a place, ordered by the gap as a share of the most allowed. It reads the player's unassisted, ranked plays; hidden ones do not count, and a chart that is not public yet never tells a place. The next DJ rank and a FULL COMBO are left to the player, which knows them from its own records.
  - `GET /charts/{chartFingerprint}/opponents` lists the players a player can race on one chart (`src/opponents.ts`): their rivals whose unassisted best under the ruleset has a public replay, and the player on the place above, best EX score first. Players who share that place stand for it with the earliest of their public replays; where none is public, nobody further up takes their place. Hidden, moderated and unranked plays do not count. A provisional chart tells only rivals, and only a player with a record on it.
  - `POST /charts/summaries` says of up to 200 charts at once how many players have an unassisted record under one ruleset, how many of them cleared the chart and how many have a FULL COMBO or better (`src/chart-summaries.ts`). Signed in, it adds the caller's rank and their three best rivals. The population is that of `GET /charts/{chartFingerprint}/scoreboard/me`: guests count, and ties share a rank. A chart with no record is left out. So is a provisional one the caller has no record on, since the answer must not tell that somebody played it; with a record, it counts the caller alone.
  - Pages: a signed-in player adds or removes a rival from the button on the other player's page, or from the button on that player's row in a chart's or a course's ranking. Adding notifies the rival; removing does not.
- **Targets**: the ranking score targets (`IR_NEXT_*`, `IR_RANK_*`, `IR_RANKRATE_*`) take the EX score at a place on the chart's ranking. The player reads `GET /charts/{chartFingerprint}/scoreboard` a page at a time (`packages/app-play/src/services/ranking-target.ts`). The rival targets (`RIVAL_RANK_*`, `RIVAL_NEXT_*`) read the same route with `rivals=1` and pick a score among the rivals and the player's own best as beatoraja does; `RIVAL_<n>` reads `GET /me/rivals` too and takes the n-th rival's entry by handle ([Score target](./play-options.md#score-target)).
- **Ghosts**: the `SCOREBOARD TOP` ghost source plays the replay of the top unassisted run under the played ruleset. The player reads the ranking's first entry and then `GET /scores/{id}/replay` (`fetchScoreboardTopReplay`). `RIVAL TOP` does the same on the ranking of the player's rivals. A chart with no ranked run, or a replay that cannot be read, plays without a ghost.
- **Rivals on the select screen**: the built-in select screen of the web player has a Rivals folder (`packages/app-play/src/services/rival-charts.ts`) for a signed-in player, guests included, who has a rival, under a ruleset the Scoreboard ranks.
  - It lists a folder per rival in the player's order, named by display name, with the handle for names that repeat. Each holds Behind, Close, Cleared only by them and Played lately: the four views of `GET /me/rivals/{handle}/charts`.
  - A list is read once its folder is opened, 50 charts at a time. It is kept for 5 minutes, or until a play is submitted, and is read again when its folder is next focused, never while it is on screen. A limit the Scoreboard sets (`429`) is waited out.
  - A chart of the library is found by its chart fingerprint. Working one out takes milliseconds, so only the charts with the same title or note count are fingerprinted (`library-chart-finder.ts`). A chart the library does not hold is listed to try when the Registry delivers it (`POST /charts/offers`), and otherwise only counted: the folder says how many of its charts can be played.
  - The device's own records can be ahead of the Scoreboard's, so a chart they disprove leaves the list, such as one cleared here from Cleared only by them. Nothing read is stored, and signing out forgets it.
- **Overtaken on the select screen**: Challenges starts with an Overtaken folder, shown under the same conditions as Rivals and read the same way (`GET /me/overtaken`).
  - A row names the rival and the gap (`24 behind Ann`). A chart on which this device's record ties or beats the rival leaves the list.
  - A chart passed since the folder was last opened starts with `NEW`. The device keeps, per account and ruleset, the time of the latest passing the folder has shown (`services/overtaken-seen.ts`). Nothing is marked the first time it is opened.
- **Almost there on the select screen**: after the charts this device's records tell of (the next DJ rank, a FULL COMBO), the Almost there folder of Challenges lists the ones only the Scoreboard knows: a clear missed by little gauge (`4% of gauge to clear`) and the place above (`8 to #11`), from `GET /me/near`.
  - It needs a signed-in player, guests included, and a ranked ruleset, but no rival. Without them the folder lists the device's charts alone. A signed-in player has the folder even with nothing played on this device.
  - It is read as the rivals' lists are, once the cursor nears the end of what is listed, and only ever adds charts at the end. A chart listed for a goal of the device's is not listed again. A chart this device's record has cleared, or taken to the place above, leaves the list.
- **Not yet achieved on the select screen**: the last folder of Challenges sorts the library's charts into three (`packages/app-play/src/services/unachieved-charts.ts`, from `POST /charts/summaries`): Not cleared, charts played but never cleared without assistance; No FULL COMBO, cleared ones nobody full-comboed; and No records. A chart is in one at most. The folder is shown signed in or not, once the Scoreboard has answered, under a ruleset it ranks.
- **Most played on the select screen**: a folder of Be-Music Registry lists the offered charts somebody has a record on, those with the most players first, at most 100 (`packages/app-play/src/services/registry-popular.ts`, from `POST /charts/summaries`). It counts players with an unassisted record under the selected ruleset, not plays. The player asks once the folder is opened and every release is listed, 200 charts at a time, and again when the folder is next open after a play is sent.
  - The library is asked about in its order, 200 charts to a request and two requests at once, as one of the three folders is opened or its end nears. All three share the answers, and charts are only ever added at the end. With the cursor still, it reads on five times at most and then says how many charts it looked at, so a large library is not fingerprinted at once.
  - A chart only others played that is not public yet is in No records, like one nobody played: leaving it out would tell that someone did. A chart this device's record has cleared or full-comboed leaves its folder.
  - The answers are kept for 5 minutes, or until a play is submitted, and are asked for again when one of the folders is next focused.
- **Sorting the built-in select screen by the Scoreboard**: three more sorts (`packages/app-play/src/services/scoreboard-sorts.ts`, from `POST /charts/summaries`): `RIVAL_DIFF`, this device's best EX score less the best rival's, the charts the player trails most on first; `RANK`, the player's place, the best first; and `CLEAR_RATE`, the share of players who cleared the chart, the highest first. The first two need an account. The LR2 and beatoraja screens do not have them.
  - Picking one in a folder, or opening a folder under one, reads the whole folder, 200 charts to a request and two requests at once. The list keeps its order and can be used meanwhile, is put in order once when everything is read, and is not sorted again for what arrives later. Charts without the information come last.
  - A folder of more than 2,000 charts does not offer them, and a folder with an order of its own (Challenges, Rivals) keeps it.
  - What was read is kept for the last folder for 5 minutes, or until a play is submitted. When it cannot be read, the order stays and the status line says so. The sort is not kept when the page is reloaded.
- **The Scoreboard on the select screen's charts**: the built-in select screen shows what the Scoreboard knows of every folder's charts, signed in or not, under a ruleset it ranks (`packages/app-play/src/services/chart-summaries.ts`, from `POST /charts/summaries`).
  - A row lights the opponent's clear lamp beside the player's own. The card tells the opponent's EX score and by how many points the player leads or trails it, the player's place among the players, and how many of them cleared the chart. The clear rate needs 10 players. The player's own record stays the device's.
  - The opponent is the rival whose folder is open, else the rival with the best EX score on the chart.
  - The charts within 30 rows of the cursor are asked for once it has rested for 150 ms. A summary is kept for 5 minutes, or until a play is submitted, and is shown until the next answer. Nothing is stored, another player signing in or out clears it, and a limit (`429`) is waited out.
  - A summary that arrives moves nothing: the list keeps its order, its cursor and its row height. Until then, and without a connection, its place stays blank.

- **The Scoreboard on LR2 and beatoraja skins**: while the player is signed in, the skins read the Scoreboard where they would read LR2IR or beatoraja's internet ranking. The select screen uses the summaries above, asked for in the same way: the player's place and the number of players, the clear rate, the full combos, and the rival with their EX score and lamp. The result screen shows the play being sent and the place the answer gives. Signed out, offline, or under a ruleset the Scoreboard does not rank, a skin shows its ranking as offline, and its select screen asks for nothing. The summaries do not say how many players have each lamp, who the players of the ranking are, or anything of a rival but the EX score and the lamp, so LR2 skins show 0 there and beatoraja skins show nothing ([LR2 skins](./lr2-skin.md), [beatoraja skins](./beatoraja-skin.md)).

### 9.1 Events

An **event** is a ranking over a few charts and a period, joined through its link (`event`, `event_chart`, `event_entry`, `src/events.ts`). It needs nothing from the player's client: the ranking is computed from the plays the Scoreboard already stores.

- **Creating**: `POST /events` takes a title, a description, one ruleset the Scoreboard ranks, a period (the end after the start and in the future, 92 days at most) and one to ten charts, as fingerprints or links to chart pages. Each chart needs at least one submitted play. A guest account cannot own an event, and a player owns at most 20. The owner is entered.
- **Joining**: an event is listed nowhere, and its id (a UUID) is the secret part of its link. Whoever has the link reads the event and, signed in with any account, a guest one included, joins with `PUT /events/{id}/entry` until it ends (up to 500 players). `DELETE` leaves. `GET /me/events` lists the events a player owns or joined.
- **Ranking**: for each player who joined, the best EX score on each chart among their plays accepted from the start up to the end, under the event's ruleset. Assisted, hidden and unranked plays and results with an `outcome` (`truncated`) under the event ruleset do not count; plays made in the period before joining do. Players are ordered by the sum; equal sums share a rank, listed in the order they joined.
- **Deleting**: only the owner can (`DELETE /events/{id}`). The plays stay.

### 9.2 Notifications

The Scoreboard tells players of two kinds of events (`src/notifications.ts`), under the bell and, if they turned it on, by push ([Services §8](./services.md#8-notifications)). Guests get them too, and keep them when their account is merged into another.

- **A rival passed your score**: a submitted play beat the player's best EX score on a chart. It means the same as in `GET /me/overtaken`: unassisted bests under the ruleset the play was made with, by plays that count, and only the rival's first play above the player's present best. Charts one rival passes within ten minutes share a notification. A play that a rival or a moderator makes visible later tells nobody.
- **Someone added you as a rival**: once in 30 days for each player, however often they remove and add you again. Players who do not allow rivals, or who blocked the other player, cannot be added and so hear nothing.

## 10. Pages (`scoreboard.be-music.app`)

The Scoreboard Worker's Hono routes read D1 directly and render Lit templates through `@be-music/service-web-theme/server`. Tailwind CSS v4 and Basecoat style the pages, following the system colour scheme. Shared service views use the same presentation models on the server and client; browser components import `@be-music/service-web-theme/client`, while htmx handles asynchronous requests and partial navigation.

Players, including guests, can edit their public bio on their own player page. The form posts to `/players/:handle/bio` on the same origin. Scoreboard normalizes line breaks, trims surrounding whitespace and accepts up to 2,000 UTF-16 code units of plain text. Saving a blank bio removes it. The bio belongs to the local player profile and stays separate from Accounts and Registry.

The same form accepts up to eight public HTTPS links, one per line, each up to 2,048 UTF-16 code units. URLs cannot include credentials. Blank lines are ignored. Links to known social, video, music, art, game, writing and support services appear first, as a row of logos whose tooltip and accessible name give the service and the URL. Every other link appears below the row with its URL spelled out. Each group keeps the order entered, and links open in new tabs. `packages/service-web-theme/src/social-links.ts` lists the services and their domains; a domain covers its subdomains. Anyone can run a Mastodon, Misskey or Pixelfed server, so only the well-known servers listed there get a logo. Clearing the links field removes them all. A submission without the field preserves existing links. Scoreboard stores the bio and links together, independently of Registry.

The initial release hides events and difficulty table progress. Set `SHOW_EVENTS=true` to show the account menu link and event pages, or `SHOW_TABLE_PROGRESS=true` to show the profile links and progress pages. Hidden pages return HTTP 404. These settings leave the APIs and stored data unchanged.

The initial release also hides course runs on the home and player pages. Set `SHOW_COURSE_RUNS=true` to list them. Direct links to courses and runs remain available.

- `/` — recent scores and course runs, with a filter that adds guests. Plays of a chart not listed yet show only to the player who made them.
- `/scores/:id` — a score, with a **Watch the replay** button that opens it in the web player when the replay is public ([Replay links](./replay-browser.md#replay-links)), and a line saying that the Scoreboard calculated the score, which links to the help on what it checks (a course run has the line too)
- `/chartsets/:id` — the charts of one work (originals, then add-ons), with the players of each listed one
- `/charts/:chartFp` — a chart's rankings, its play counts and lamp spread, and its details (mode, TOTAL,
  judge rank, long-note mode, file hashes). For a chart not listed yet, the ranking and the play counts of its files come
  from the viewer's own plays alone. Signed in, a **Rivals** switch keeps only the viewer's rivals, and
  each other player's row has a button that adds or removes them as a rival.
- `/players/:handle` — a profile with the player's figures (plays, charts, average rate, and the lamp and DJ
  Rank spreads of their bests) and their latest plays and course runs. A signed-in visitor gets buttons that add the
  player as a rival or remove them, and block or unblock them.
- `/players/:handle/tables/:tableId` — the player's progress through one difficulty table: per level, a bar of the
  clear lamps of their unassisted bests under each of the three rulesets side by side, whatever the display ruleset.
  `?level=` lists that level's charts with the three lamps. The profile links to every table that has been read.
- Every address under `/players/:handle` redirects from a handle the player has since changed to the current one
  (`src/pages/former-handle.ts`). A player may take the old handle back, so browsers check the redirect every time.
- `/events` — the signed-in player's events (owned or joined) and the form that creates one; `/events/:id` — an event's period, ruleset and charts, the button that joins or leaves, and its ranking with each player's total and per-chart EX scores linked to the plays. Both stay out of search engines.
- `/rivals` — the signed-in player's rivals, numbered in their order with buttons that move each one up or down, the
  players who have them as a rival (mutual ones marked, with buttons that add one back or block one), the switch that
  lets others add them, and the players they block. It is
  on the Scoreboard because Accounts owns `/settings` in OIDC deployments.
- `/courses/:courseFp` — a course's ranking (each player's best EX score, lamp, BP and trophy; guests and
  rivals behind the chart page's switches, and the assisted one shows only bests kept before assisted runs went unranked), its stages linked to their chart pages, its run counts,
  lamp spread and details (kind, constraints). A course no player with an account has run stays out of search engines.
- `/course-scores/:id` — a course run under every ruleset (stages reached, trophy), broken down stage by
  stage under the display ruleset (judgments, BP, the gauge each stage handed on, the stages never reached), with its
  replay to download and, for its player, the switch that hides it. A public run also has a **Watch the replay** button
  that opens it in the web player ([Replay links](./replay-browser.md#replay-links)). The top page lists the latest course runs below the plays.

Every page shows its figures under one **display ruleset** (LR2, beatoraja or DX Mode), chosen in the header and kept in a
cookie; a play's own ruleset is shown alongside as "played with". The switch is its own URL
(`/ruleset/:id?next=…`, which only returns to Scoreboard pages), so page URLs stay shareable without
changing the setting of whoever opens them. Since a page depends on that cookie, pages are `Cache-Control: private,
max-age=0`. The chart page links to the chart elsewhere, once per file it is known by, in the formats BMS Search itself
uses: Mocha-Repository, MinIR and BMS Search (`/patterns/{sha256}`) by the file SHA-256, and LR2IR Archive
(`lr2ir.com`) and BMS-IR (`bms-ir.org`, in the format of its own links) by the MD5 when a play has reported it. The original LR2IR has closed, so it gets no link. A chart with no known hash gets a title search on BMS Search.

Browser-side behaviour is one plain client script (`client/main.ts`) bundled with htmx 4. The filter switches, the chart
page's file choice and the ruleset menu keep their plain links, and htmx fetches the same page and morphs only `<main>`
and the header into the page in view (`src/pages/partial-swap.ts`): scroll position, focus and open popovers stay, and
the filter URL goes into the history (the ruleset switch adds no entry). Signing out, hiding a play and saving the
profile update the page the same way instead of reloading it. Without the script, the links navigate as before.

### Chart statistics and creator pages

For listed charts, statistics count visible, unassisted ranked plays, including guests, separately for each ruleset. Truncated results are excluded. The clear rate uses plays as its denominator. FAST and SLOW are judgment totals. The ten failure counts divide the time from zero through the last note end into equal intervals. Only survival gauge failures with a recorded position count. Giving up does not add a failure.

Use `?device=` on the chart ranking to filter by the replay sources that produced input (`keyboard`, `controller`, `touch`, `mixed` or `unknown`). This describes reported input and cannot verify hardware. The filter leaves aggregate statistics unchanged. Older plays have no failure position and use `unknown`.

Registry links to `/creators/{kind}/{id}?page=1` for an artist, team or track. The page shows the selected ruleset for up to 50 distinct published chart fingerprints. Deploy Registry with the `RegistryLibrary.chartStatsPage` method and apply Scoreboard migrations 0024 and 0025 before deploying Scoreboard.

### Be-Music Registry

The Scoreboard and Be-Music Registry ask each other over one service binding each way ([ADR 0055](./adr/0055-registry-scoreboard-bindings.md)). The interfaces are declared in `@be-music/registry-schema`. A page asks with a time limit and renders without the answer when the Registry is missing, fails or is slow.

- **Chart and course pages** list the Registry's public tracks that deliver the chart, and its published Courses with the course fingerprint, above the other sites (`RegistryLibrary.chartTracks`, `coursesByFingerprint`). A chart whose plays never gave a title or artist shows the Registry's. Links use `REGISTRY_ORIGIN`, or the sibling of the request's host.
- **Playing a listed chart**: `POST /charts/offers` takes up to 200 chart fingerprints and answers, for each chart the Registry delivers, the newest public Release as a catalog entry of that chart alone (`RegistryLibrary.chartEntries`), so the web player can list a chart its library does not hold. It needs no session. `available` is `false` when the Registry cannot be asked, which is not the same as a chart it does not list.
- **Difficulty tables**: the hourly Cron Trigger also follows the tables the Registry publishes (`publishedTables`) and reads them through the binding (`RegistryLibrary.fetch`, table files only), so it reads them while the preview's hosts are behind Cloudflare Access. When the Registry answers the list, the tables it no longer publishes are removed with their entries. When it does not answer, the tables stay.
- **What the Registry reads** (`ScoreboardCharts`): the chart fingerprints of confirmed chart files, the chartset of a listed chart, and the LR2 players, plays and clears of each chart that has a page here (zero until it is listed). A provisional chart's chartset stays out.

### Public chart reads

Routes under `/api/public/v0` return 404 by default. Set `ENABLE_PUBLIC_API=true` to publish them. Ranking embeds work with either setting.

`GET /api/public/v0/charts/{chartFingerprint}?ruleset=lr2` returns up to ten non-guest, unassisted ranking entries and the ruleset's statistics for a listed chart. The player count at the top level follows the ranking filters. The count under `statistics` includes guests. Statistics are null without eligible plays. Reads allow cross-origin access without credentials. See `/api/public/v0/openapi.json` for the schema. Version 0 may change without its path moving. From `/api/public/v1` on, a breaking change gets a new path ([Versioning and migration](./versioning.md#6-services)). The version covers the shape of the response, not how long the beta keeps its rankings.

Copy the iframe from the chart page or use `/embed/charts/{chartFingerprint}?ruleset=lr2&lang=ja`. The script-free ranking defaults to English and LR2.

### Local reference scores

Reference scores are hidden by default: `/references` returns 404, and neither the home page nor chart pages mention them. Set `SHOW_REFERENCE_SCORES=true` to show them. Records already saved in a browser stay there while the feature is hidden.

At `/references`, select an [LR2](https://alchemistark.hatenablog.jp/entry/2013/12/16/032132) or [beatoraja](https://github.com/exch-bms2/beatoraja/blob/master/src/bms/player/beatoraja/PlayDataAccessor.java) SQLite score file (up to 64 MiB and 100,000 distinct hashes per file). A browser worker derives the highest EX score per file hash within this import. A matching hash replaces its previous reference even if the new score is lower. Chart pages match these records through file aliases. They never enter rankings or leave the browser. IndexedDB is shared by everyone using the same browser profile on this origin. Delete records on the references page before handing over a shared device.

## 11. OG images and sharing

Score share images are drawn with browser Canvas 2D (`client/score-card.ts`). A 1200 × 630 card is uploaded through `PUT /api/v0/scores/:id/card` and served at `/scores/:id/card`. A missing card falls back to the site’s default image.

Only the score owner can upload a card. Empty data, data over 512 KiB and unsupported image formats are rejected. PNG, WebP and JPEG are detected and stored at `cards/scores/{scoreId}/{hash}.{extension}`. The URL version derives from the content hash, and replacing a card deletes the old image.

Cards show title, artist, level, lamp, score, judgments, rank, ruleset, player and date. Available chart documents provide a dense chart excerpt; unsupported excerpts use decorative notes. Important content stays 24 px from edges, outside 48 px corner squares and the lower-left label area. `src/pages/share-card-safe-area.ts` and its tests define the layout.

Client-generated images are not used for score verification. Course runs also have browser-generated cards (`client/course-card.ts`), uploaded through `PUT /api/v0/course-scores/{id}/card` and served at `/course-scores/{id}/card`. The right panel lists stage titles, score rates and clear/fail/unreached states instead of a playfield. It has five rows: a course with more stages shows four, and the fifth row says how many more there are. The heading shows course kind, stages reached and trophy.

The pages of charts, courses, players, chartsets and events have cards too, at the page's path with `/card` after it. The Worker draws them when a link preview asks (`src/pages/link-cards.ts`, [ADR 0082](./adr/0082-link-preview-cards.md)). A player's card shows their avatar, and an event's the avatar of who runs it. A chart's card, and the card of its chartset, show the `#STAGEFILE` and `#BANNER` when the Registry publishes the chart. A chart that is not listed has no player count.

## 12. Moderation

Owners can hide their scores and course runs. Signed-in viewers can report another player's visible score or course run, or the player, once each, with a reason of up to 500 characters.

Set the Scoreboard secret `MODERATOR_SUBS` to comma-separated Accounts subject IDs. Only listed non-guest accounts can open `/admin`, which lists the open reports, what is hidden, the suspended players and the history. Anyone else, signed in or not, gets the 404 of a route that does not exist, for the page and everything under it, as on the Registry. Moderators can act on a report there, or without one on the page of the score, course run or player:

| Action                     | Effect                                                                                               | Undone by                                                        |
| -------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Hide a score or course run | It leaves the rankings, bests, figures and lists, and its player cannot show it (`score-moderated`)  | Releasing it, which leaves it hidden until its player shows it   |
| Hide a profile             | Everyone sees the default name and icon, and no bio or links. The handle stays, as Accounts owns it  | Showing it again, as the player last left it                     |
| Suspend a player           | Submissions answer `403` `account-suspended`, and all the player's scores and course runs are hidden | Lifting the suspension, which shows only what the suspension hid |
| Dismiss a report           | Closes that report alone                                                                             | —                                                                |

- Hiding or suspending needs a reason: an open report, or the moderator's own. Acting closes the open reports of that score, run or player.
- Every action is kept in `moderation_action` with its moderator, reason and time, written in the transaction of the change. Players are told that something is hidden or suspended, but not the reason.
- Moderators can open what moderation hid, its public replay included, but neither what a player hid themselves nor a private replay.
- A hidden profile keeps its contents in `profile.withheld`, and changes from Accounts go there. A play hidden by a suspension is marked `withheld`. Both put the effect into the columns every query already reads, so a new query needs no check of its own.
- A guest's suspension moves to the account the guest is merged into. A suspended player can still start over with a new account.
- The web player tells a suspended player why a play was not submitted. It keeps the play for up to 30 days and submits it if the suspension is lifted.

Input anomaly detection remains unimplemented.

## 13. Testing

- **Pure functions** — verification, ranking and card layout data — are tested as usual (see AGENTS.md).
- **API**: Hono's `app.request()` runs requests end to end without a server, with D1 and R2 bindings from **Miniflare**
  (`getD1Database()` / `getR2Bucket()`), so migrations and queries run against workerd's real SQLite. This runs inside
  the normal `vp test`.

- Workers-only behaviour and the CPU limit are not covered by these tests; CPU time is measured separately.

## Optional bmson zero-total policy

Per-play `bmsonTotalMode` defaults to `beatoraja`; `spec` suppresses positive recovery only for normalized percentage TOTAL 0. Browser Play options exposes **bmson TOTAL 0** and terminal accepts `--bmson-total-mode spec`. The typed replay field is authoritative; absence means compatibility regardless of the viewer. Affected manual plays and courses remain stored and simulated with `unranked: 'bmson-total'`, without ordinary best-record or ranking updates. Positive-total opt-ins remain comparable. Damage, initial HP, carry and chart fingerprints stay unchanged. See [ADR 0030](./adr/0030-bmson-zero-total.md).
