import { MAX_BINDING_FINGERPRINTS, RIVAL_CHART_VIEWS } from '@be-music/registry-schema';
import * as v from 'valibot';
import { PLAYED_RULESET_IDS, RESULT_OUTCOMES, RULESET_IDS } from '../rulesets.ts';

/**
 * Request and response schemas of `/api/v0`. The request schemas validate what comes in; the response schemas describe
 * what goes out. Both feed the OpenAPI document (`GET /api/v0/openapi.json`), so the document cannot drift from the
 * validation the routes run. A route checks what it answers by type (`c.json(page satisfies Answer<typeof …>)`), so the
 * document cannot drift from the answers either.
 */

/** What a route described by the response schema `Schema` answers. */
export type Answer<Schema extends v.GenericSchema> = v.InferOutput<Schema>;

const described = <T extends v.GenericSchema>(schema: T, description: string) =>
  v.pipe(schema, v.description(description));

// ---------------------------------------------------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------------------------------------------------

export const rulesetSchema = described(v.picklist(RULESET_IDS), 'Ruleset the figures are simulated under.');

const playedRulesetSchema = described(v.picklist(PLAYED_RULESET_IDS), 'Ruleset the player played under.');

const flagSchema = (description: string) =>
  v.optional(described(v.picklist(['0', '1', 'true', 'false']), description), '0');

export const rankingQuery = v.object({
  ruleset: rulesetSchema,
  assisted: flagSchema('Rank assisted plays (their own ranking) instead of unassisted ones.'),
  anonymous: flagSchema('Include anonymous players.'),
  played: flagSchema('Only players who played the chart under this ruleset at least once.'),
  rivals: flagSchema('Only my rivals, ranked among themselves (I am left out). Needs a session.'),
  offset: v.optional(described(v.pipe(v.string(), v.toNumber(), v.integer(), v.minValue(0)), 'Entries to skip.'), '0'),
  limit: v.optional(
    described(v.pipe(v.string(), v.toNumber(), v.integer(), v.minValue(1), v.maxValue(100)), 'Entries to return.'),
    '50',
  ),
});

export const myRankQuery = v.object({
  ruleset: rulesetSchema,
  assisted: flagSchema('My rank among assisted plays instead of unassisted ones.'),
});

export const submissionBody = v.object({
  replay: described(v.unknown(), 'The replay (`be-music-replay`, docs/replay.md).'),
  playDocument: described(
    v.unknown(),
    'Fingerprint document of the played chart (the rolled branches); it must hash to `chart.playFingerprint`.',
  ),
  chartDocument: v.optional(
    described(
      v.unknown(),
      'Fingerprint document of the whole chart (every branch). Required the first time the server sees the chart.',
    ),
  ),
});

export const courseSubmissionBody = v.object({
  courseReplay: described(v.unknown(), 'The course replay (`be-music-course-replay`, docs/replay.md).'),
  stages: described(
    v.array(
      v.object({
        playDocument: described(
          v.unknown(),
          'Fingerprint document of the stage chart as played; it must hash to the stage’s `chart.playFingerprint`.',
        ),
        chartDocument: v.optional(
          described(
            v.unknown(),
            'Fingerprint document of the whole stage chart. Required the first time the server sees the chart.',
          ),
        ),
      }),
    ),
    'The fingerprint documents of each played stage, in the order the stages were played. Empty for a NONSTOP run, whose stages are rebuilt from `stageCharts`.',
  ),
  stageCharts: v.optional(
    described(
      v.array(
        v.object({
          stage: described(v.pipe(v.number(), v.integer(), v.minValue(0)), 'The course stage, zero-based.'),
          chart: described(
            v.unknown(),
            'The stage chart as loaded (`BeMusicJSON`, `#RANDOM` still in); it must hash to the stage’s chart fingerprint. Used to verify the run, never stored.',
          ),
          pms: v.optional(described(v.boolean(), 'Whether the chart is a `.pms` file (a lane-mode input).')),
          pedal: v.optional(
            described(
              v.boolean(),
              'Whether the chart’s file or folder name marks channel 17 as a foot pedal (a lane-mode input).',
            ),
          ),
        }),
      ),
      'The charts of the stages the server rebuilds: every stage the run never reached (their notes count as BP), and every stage of a NONSTOP run (stitched again to verify the play).',
    ),
  ),
});

// ---------------------------------------------------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------------------------------------------------

/** Every error answers `{ error }`, a stable kebab-case code, plus a `detail` for some. */
export const errorResponse = (codes: readonly [string, ...string[]]) =>
  v.object({
    error: described(v.picklist(codes), 'Error code.'),
    detail: v.optional(described(v.string(), 'Human-readable detail, for some errors.')),
  });

const clearLamp = described(
  v.pipe(v.number(), v.integer(), v.minValue(0)),
  'Clear lamp, by its stored rank: 0 NO PLAY, 1 FAILED, 2 ASSIST EASY, 3 EASY, 4 CLEAR, 5 HARD, 6 EX HARD, 7 FULL COMBO, 8 PERFECT, 9 MAX, ' +
    '10 LIGHT ASSIST EASY. Ranks are append-only, not an order: LIGHT ASSIST EASY sits between ASSIST EASY and EASY.',
);
const epochMs = (description: string) => described(v.pipe(v.number(), v.integer()), `${description} (epoch ms).`);
const player = v.object({ handle: v.string(), displayName: v.string() });

export const accountResponse = v.object({
  handle: v.string(),
  displayName: v.string(),
  anonymous: described(v.boolean(), 'True until the account has a way back in (a passkey).'),
  passkeys: v.pipe(v.number(), v.integer()),
  avatarUrl: described(v.string(), 'The player icon: the uploaded one, or one generated from the account.'),
});

export const playerSummaryResponse = v.object({
  accountId: described(v.string(), 'The Accounts `sub` the summary belongs to.'),
  handle: v.string(),
  plays: described(v.pipe(v.number(), v.integer()), 'Plays, hidden and unranked ones left out.'),
  charts: described(v.pipe(v.number(), v.integer()), 'Charts played.'),
  playsThisWeek: described(v.pipe(v.number(), v.integer()), 'Plays in the last seven days.'),
  playTimeMs: described(v.pipe(v.number(), v.integer()), 'Time spent playing, in milliseconds.'),
  courseRuns: described(v.pipe(v.number(), v.integer()), 'Course runs, hidden and unranked ones left out.'),
  lastPlayedAt: v.nullable(epochMs('The newest play')),
});

/** What the Registry lets an account add to its library (`LibrarySubscription` of `@be-music/registry-schema`). */
const subscriptionType = v.picklist(['artist', 'team', 'package', 'track', 'chart']);

export const librarySubscriptionResponse = v.object({
  type: subscriptionType,
  id: v.string(),
  name: described(v.nullable(v.string()), 'The target’s name now, or null once it can no longer be read.'),
  catalogURL: described(v.string(), 'The target’s BMS Library Catalog on the Registry.'),
  subscribedAt: described(v.string(), 'When it was added (ISO 8601).'),
});

export const librarySubscriptionsResponse = v.object({ items: v.array(librarySubscriptionResponse) });

export const subscriptionRevisionResponse = v.object({
  revision: described(v.pipe(v.number(), v.integer()), 'How many times the subscription changed.'),
});

export const libraryReasonsResponse = v.object({
  reasons: described(
    v.array(v.object({ kind: subscriptionType, id: v.string(), name: v.string() })),
    'The subscriptions that bring the target in, oldest first; empty when it is not in the library.',
  ),
});

const rivalPlayer = v.object({
  handle: v.string(),
  displayName: v.string(),
  anonymous: v.boolean(),
  avatarUrl: v.string(),
  since: epochMs('When the player was added'),
});

const difficultyTableSummary = v.object({
  id: described(v.string(), 'The Scoreboard’s slug for the table.'),
  name: v.string(),
  symbol: described(v.string(), 'The prefix of the table’s levels, such as `sl`.'),
  sourceURL: described(v.string(), 'The table’s own page.'),
  entryCount: v.pipe(v.number(), v.integer()),
  updatedAt: v.nullable(epochMs('When the entries were last read')),
});

export const tablesResponse = v.object({ tables: v.array(difficultyTableSummary) });

const levelLamps = v.object({
  played: described(v.pipe(v.number(), v.integer()), 'Charts of the level the player has an unassisted best on.'),
  lamps: v.array(v.object({ lamp: v.pipe(v.number(), v.integer()), count: v.pipe(v.number(), v.integer()) })),
});

export const tableProgressResponse = v.object({
  handle: v.string(),
  table: difficultyTableSummary,
  levels: described(
    v.array(
      v.object({
        level: v.string(),
        charts: described(v.pipe(v.number(), v.integer()), 'Charts the table lists at this level.'),
        rulesets: described(v.record(v.string(), levelLamps), 'The lamps under each ruleset, keyed by ruleset id.'),
      }),
    ),
    'The table’s levels, in its own order.',
  ),
});

export const eventBody = v.object({
  title: described(v.string(), 'Up to 80 characters.'),
  description: v.optional(described(v.string(), 'Up to 500 characters.')),
  ruleset: described(v.string(), 'The ruleset the event ranks under: one the Scoreboard ranks.'),
  startsAt: epochMs('When plays start to count'),
  endsAt: epochMs('When plays stop counting; after the start by at most 92 days, and in the future'),
  charts: described(
    v.pipe(v.array(v.string()), v.maxLength(50)),
    'One to ten charts the Scoreboard has a play of: chart fingerprints or links to their pages.',
  ),
});

const eventSummary = v.object({
  id: v.string(),
  title: v.string(),
  description: v.string(),
  ruleset: v.string(),
  startsAt: epochMs('When plays start to count'),
  endsAt: epochMs('When plays stop counting'),
  owner: player,
  entryCount: described(v.pipe(v.number(), v.integer()), 'Players who joined.'),
});

export const eventsResponse = v.object({ events: v.array(eventSummary) });

const chartCounts = {
  noteCount: described(v.pipe(v.number(), v.integer()), 'Notes of the chart, a long note counting once.'),
  judgmentCount: described(
    v.pipe(v.number(), v.integer()),
    'Judgments the ruleset gives the chart, a charge note counting twice: half of its maximum EX score.',
  ),
};

export const eventResponse = v.object({
  ...eventSummary.entries,
  charts: v.array(
    v.object({
      chartFingerprint: v.string(),
      title: v.nullable(v.string()),
      artist: v.nullable(v.string()),
      ...chartCounts,
    }),
  ),
  maxEX: described(
    v.pipe(v.number(), v.integer()),
    'The most EX score a player can total: two per judgment of the charts.',
  ),
  ranking: described(
    v.array(
      v.object({
        rank: v.pipe(v.number(), v.integer()),
        handle: v.string(),
        displayName: v.string(),
        anonymous: v.boolean(),
        avatarUrl: v.string(),
        totalEX: v.pipe(v.number(), v.integer()),
        charts: described(
          v.array(v.nullable(v.object({ exScore: v.pipe(v.number(), v.integer()), scoreId: v.string() }))),
          'One per chart, in the event’s order: the best play in the period, or null.',
        ),
      }),
    ),
    'The players who joined, by total EX score; equal totals share a rank.',
  ),
  isOwner: described(v.boolean(), 'Whether the caller owns the event.'),
  joined: described(v.boolean(), 'Whether the caller has joined.'),
});

export const rivalsResponse = v.object({
  rivals: described(
    v.array(rivalPlayer),
    'The players I follow as rivals, in my order: a new rival goes last. `RIVAL_<n>` targets the n-th.',
  ),
  limit: described(v.pipe(v.number(), v.integer()), 'How many rivals I may have.'),
  allowRivals: described(v.boolean(), 'Whether other players may add me as a rival.'),
});

const chartBest = {
  exScore: described(v.pipe(v.number(), v.integer()), 'Best EX score.'),
  clearLamp,
  missCount: described(v.pipe(v.number(), v.integer()), 'Fewest BP.'),
};

const chartFacts = {
  chartFingerprint: described(v.string(), 'Chart fingerprint (`bmfp0:…`), the ranking key.'),
  title: v.nullable(v.string()),
  subtitle: v.nullable(v.string()),
  artist: v.nullable(v.string()),
  genre: v.nullable(v.string()),
  playLevel: described(v.nullable(v.string()), 'The chart’s level as it writes it.'),
  difficulty: described(v.nullable(v.number()), '1 BEGINNER to 5 INSANE.'),
  laneMode: v.nullable(v.string()),
  ...chartCounts,
};

const listedChart = v.object({
  ...chartFacts,
  mine: described(v.nullable(v.object(chartBest)), 'My unassisted bests; null when I have none.'),
  rival: described(v.object({ ...player.entries, ...chartBest }), 'The rival and their unassisted bests.'),
  at: v.optional(
    epochMs(
      'When the rival set the lamp (`rival-cleared`), last played the chart (`recent`) or passed me (`/me/overtaken`)',
    ),
  ),
});

/** What every list of charts reads by: the ruleset and the page. */
export const chartPageQuery = v.object({
  ruleset: rulesetSchema,
  cursor: v.optional(described(v.pipe(v.string(), v.maxLength(1000)), 'The `nextCursor` of the page before.')),
  limit: v.optional(
    described(v.pipe(v.string(), v.toNumber(), v.integer(), v.minValue(1), v.maxValue(100)), 'Charts to return.'),
    '50',
  ),
});

export const rivalChartsQuery = v.object({
  view: described(
    v.picklist(RIVAL_CHART_VIEWS),
    '`behind`: the rival’s EX score is the higher. `close`: the scores are within 1% of the maximum. `rival-cleared`: the rival cleared the chart and I have not. `recent`: the rival’s latest plays.',
  ),
  ...chartPageQuery.entries,
});

export const chartPageResponse = v.object({
  items: v.array(listedChart),
  nextCursor: described(v.nullable(v.string()), 'The cursor of the next page; null on the last.'),
});

const nearChart = v.object({
  ...chartFacts,
  mine: described(v.object(chartBest), 'My unassisted bests.'),
  near: described(
    v.variant('kind', [
      v.object({
        kind: v.literal('clear'),
        gauge: described(v.number(), 'How much more gauge my best failed play needed to clear, in percent.'),
      }),
      v.object({
        kind: v.literal('rank'),
        rank: described(v.pipe(v.number(), v.integer()), 'The next place above mine.'),
        points: described(v.pipe(v.number(), v.integer()), 'The EX score to add to share that place.'),
      }),
    ]),
    'What I am just short of; a clear when both apply.',
  ),
});

export const nearChartsResponse = v.object({
  items: v.array(nearChart),
  nextCursor: chartPageResponse.entries.nextCursor,
});

export const opponentsQuery = v.object({ ruleset: rulesetSchema });

export const opponentsResponse = v.object({
  opponents: v.array(
    v.object({
      ...player.entries,
      anonymous: v.boolean(),
      avatarUrl: v.string(),
      exScore: described(v.pipe(v.number(), v.integer()), 'Their best EX score.'),
      scoreId: described(v.string(), 'The play that set it; `GET /scores/{id}/replay` reads its replay.'),
      clearLamp,
      rival: described(v.boolean(), 'Whether I have them as a rival.'),
      above: described(v.boolean(), 'Whether they hold the place above mine.'),
    }),
  ),
});

export const chartOffersBody = v.object({
  chartFingerprints: described(
    v.pipe(v.array(v.string()), v.maxLength(MAX_BINDING_FINGERPRINTS)),
    'The charts to look up, by chart fingerprint.',
  ),
});

export const chartOffersResponse = v.object({
  available: described(v.boolean(), 'Whether the Registry answered. When false, `offers` is empty and says nothing.'),
  offers: described(
    v.record(v.string(), v.object({ issuer: v.string(), entry: v.looseObject({}) })),
    'By chart fingerprint, the newest public Release that delivers the chart: the Registry that issued it and its catalog entry (`CatalogEntry` of `@be-music/registry-schema`), narrowed to the chart. A chart the Registry does not list is left out.',
  ),
});

export const chartSummariesBody = v.object({
  ruleset: rulesetSchema,
  chartFingerprints: described(
    v.pipe(v.array(v.string()), v.maxLength(MAX_BINDING_FINGERPRINTS)),
    'The charts to summarize, by chart fingerprint.',
  ),
});

const playerCount = (text: string) => described(v.pipe(v.number(), v.integer()), text);

export const chartSummariesResponse = v.object({
  charts: described(
    v.record(
      v.string(),
      v.object({
        players: playerCount('Players with an unassisted record, guests included.'),
        clearedPlayers: playerCount('How many of them cleared the chart.'),
        fullComboPlayers: playerCount('How many of them have a FULL COMBO or better.'),
        myRank: v.optional(playerCount('My place by EX score among them; left out when I have no record.')),
        rivals: v.optional(
          described(
            v.array(v.object({ ...player.entries, ...chartBest })),
            'My rivals with the best EX scores, three at most. Only when signed in.',
          ),
        ),
      }),
    ),
    'By chart fingerprint. A chart with no record is left out, and so is one not listed yet that I have no record on. Until a chart is listed, I alone am counted.',
  ),
});

export const rivalSettingsBody = v.object({
  allowRivals: v.optional(described(v.boolean(), 'Whether other players may add me as a rival.')),
  order: v.optional(
    described(
      v.pipe(v.array(v.string()), v.maxLength(1000)),
      'Every rival’s handle, once each, in the order I want them.',
    ),
  ),
});

export const blocksResponse = v.object({
  blocks: described(v.array(rivalPlayer), 'The players I block, oldest first.'),
});

export const profileUpdateBody = v.object({
  handle: v.optional(
    described(
      v.string(),
      'New handle: letters, digits and `_`, 3 to 15 characters, case-insensitive. The old handle stays reserved for the player and its pages redirect.',
    ),
  ),
  displayName: v.optional(
    described(v.string(), 'New display name: 1 to 32 characters, no line breaks or control characters.'),
  ),
});

const rulesetOutcome = v.object({
  ruleset: rulesetSchema,
  rulesetRevision: described(v.string(), 'Revision of the ruleset the play was simulated under (`lr2/0`, ...).'),
  exScore: v.pipe(v.number(), v.integer()),
  noteCount: v.pipe(v.number(), v.integer()),
  clearLamp,
  missCount: described(v.pipe(v.number(), v.integer()), 'BP: BADs plus POORs.'),
  rank: described(
    v.pipe(v.number(), v.integer()),
    'The player’s rank on the chart after this play; 0 (and `players` 0) for an unranked play.',
  ),
  players: v.pipe(v.number(), v.integer()),
  improved: described(
    v.object({ exScore: v.boolean(), lamp: v.boolean(), missCount: v.boolean() }),
    'Which personal bests this play improved.',
  ),
  outcome: v.optional(
    described(
      v.picklist(RESULT_OUTCOMES),
      '`truncated`: the play stopped where its played gauge emptied, and this ruleset’s gauge would have carried on: the figures go only up to that point, and it is not ranked (ADR 0019). Absent for a play judged in full.',
    ),
  ),
});

const notSimulated = described(
  v.array(
    v.object({
      ruleset: rulesetSchema,
      reason: described(
        v.picklist(['gauge', 'custom-judge']),
        'Why: the gauge is not one the ruleset defines, or CUSTOM JUDGE (beatoraja only) has no reading under it.',
      ),
    }),
  ),
  'The rulesets the play cannot be judged under, with no figures (ADR 0019); absent when every ruleset judged it.',
);

export const submissionResponse = v.object({
  scoreId: v.string(),
  chartFingerprint: described(v.string(), 'Chart fingerprint (`bmfp0:…`), the ranking key.'),
  results: described(v.array(rulesetOutcome), 'The play under every ruleset that could judge it.'),
  notSimulated: v.optional(notSimulated),
  unranked: v.optional(
    described(
      v.picklist(['tempo', 'course-stage', 'bmson-total', 'no-save']),
      'Why the play was stored without ranking it: another tempo, a standalone course stage, bmson zero-total no recovery, ' +
        'or an option whose source saves no data from the play (no-save). ' +
        'It moves no personal best and stays out of the rankings and lists.',
    ),
  ),
});

export const scoreVisibilityBody = v.object({
  hidden: described(
    v.boolean(),
    'Hide the play (`true`): it leaves the rankings, the personal bests, the figures and every list, and only its player can open it. `false` shows it again.',
  ),
});

export const scoreVisibilityResponse = v.object({ id: v.string(), hidden: v.boolean() });

export const scoreResponse = v.object({
  id: v.string(),
  chartFingerprint: v.string(),
  playFingerprint: described(v.string(), 'Fingerprint of the branches this play rolled.'),
  player: v.nullable(player),
  playedRuleset: playedRulesetSchema,
  gauge: v.string(),
  assisted: v.boolean(),
  assistFlags: v.array(v.string()),
  verification: described(v.string(), 'Highest verification layer passed (`L3`, `L4`, ...).'),
  createdAt: epochMs('When the play was accepted'),
  hidden: described(v.boolean(), 'Hidden by its player: only the player sees a hidden play.'),
  results: v.array(
    v.object({
      ruleset: rulesetSchema,
      rulesetRevision: v.string(),
      exScore: v.pipe(v.number(), v.integer()),
      noteCount: v.pipe(v.number(), v.integer()),
      clearLamp,
      missCount: v.pipe(v.number(), v.integer()),
      maxCombo: v.pipe(v.number(), v.integer()),
      gaugeType: v.string(),
      gaugeFinal: described(v.nullable(v.number()), 'Gauge at the end of the play, in percent.'),
      judges: described(v.record(v.string(), v.number()), 'Judgment counts.'),
      outcome: described(
        v.nullable(v.picklist(RESULT_OUTCOMES)),
        '`truncated` for figures judged only up to where the play stopped (ADR 0019); null for a ranked result.',
      ),
    }),
  ),
});

const rankingEntry = v.object({
  rank: described(v.pipe(v.number(), v.integer()), 'Competition rank: ties share a rank.'),
  handle: v.string(),
  displayName: v.string(),
  anonymous: v.boolean(),
  avatarUrl: v.string(),
  exScore: v.pipe(v.number(), v.integer()),
  exScoreId: described(v.string(), 'The score that set the best EX-Score.'),
  noteCount: described(
    v.pipe(v.number(), v.integer()),
    'Judgments of that score under this ruleset, the DJ LEVEL’s scale.',
  ),
  clearLamp,
  missCount: v.pipe(v.number(), v.integer()),
  playCount: v.pipe(v.number(), v.integer()),
  playedHere: described(v.boolean(), 'Played under this ruleset at least once.'),
  achievedAt: epochMs('When the best EX-Score was set'),
});

export const rankingResponse = v.object({
  entries: v.array(rankingEntry),
  players: described(v.pipe(v.number(), v.integer()), 'Players matching the filters.'),
  offset: v.pipe(v.number(), v.integer()),
  limit: v.pipe(v.number(), v.integer()),
});

export const myRankResponse = v.object({
  rank: v.pipe(v.number(), v.integer()),
  players: v.pipe(v.number(), v.integer()),
  exScore: v.pipe(v.number(), v.integer()),
  exScoreId: v.string(),
  clearLamp: described(v.pipe(v.number(), v.integer()), 'Best clear lamp (see the score results).'),
  missCount: described(v.pipe(v.number(), v.integer()), 'Fewest BP.'),
  playCount: v.pipe(v.number(), v.integer()),
});

const courseRulesetOutcome = v.object({
  ruleset: rulesetSchema,
  rulesetRevision: described(v.string(), 'Revision of the ruleset the run was simulated under (`lr2/0`, ...).'),
  exScore: v.pipe(v.number(), v.integer()),
  noteCount: described(v.pipe(v.number(), v.integer()), 'Judgment notes over every stage, reached or not.'),
  clearLamp,
  missCount: described(v.pipe(v.number(), v.integer()), 'BP, with every note the run never judged.'),
  maxCombo: described(v.pipe(v.number(), v.integer()), 'The course-wide max combo.'),
  stagesPlayed: described(v.pipe(v.number(), v.integer()), 'Stages reached under this ruleset.'),
  trophy: described(v.nullable(v.string()), 'The best trophy the run earned, by name.'),
  rank: described(
    v.pipe(v.number(), v.integer()),
    'The player’s rank on the course after this run; 0 (and `players` 0) for an unranked run.',
  ),
  players: v.pipe(v.number(), v.integer()),
  improved: described(
    v.object({ exScore: v.boolean(), lamp: v.boolean(), missCount: v.boolean(), trophy: v.boolean() }),
    'Which personal bests on the course this run improved.',
  ),
  outcome: v.optional(
    described(
      v.picklist(RESULT_OUTCOMES),
      '`truncated`: the run stopped at a failed stage, and this ruleset’s gauge would have carried on: the figures go only up to that point, and it is not ranked (ADR 0019). Absent for a run judged in full.',
    ),
  ),
});

export const courseSubmissionResponse = v.object({
  courseScoreId: v.string(),
  courseFingerprint: described(v.string(), 'Course fingerprint (`bmcourse0:…`), the ranking key.'),
  results: described(v.array(courseRulesetOutcome), 'The run under every ruleset that could judge it.'),
  notSimulated: v.optional(notSimulated),
  unranked: v.optional(
    described(
      v.picklist(['tempo', 'unreleased', 'bmson-total', 'assist']),
      'Why the run was stored without ranking it (including bmson zero-total no recovery): a stage played at another tempo, a course that is not ' +
        'released (a made or a drawn random course), or a stage played with an assist option (assist). It moves no course best and stays out of the rankings and lists.',
    ),
  ),
});

export const courseResponse = v.object({
  courseFingerprint: v.string(),
  name: described(v.string(), 'The name the course was first submitted with.'),
  kind: described(v.picklist(['grade', 'expert', 'nonstop']), 'Course kind.'),
  constraints: described(v.array(v.string()), 'Constraints, normalized and sorted (`gauge_lr2`, `grade_mirror`, ...).'),
  stages: v.array(
    v.object({
      chartFingerprint: v.string(),
      title: described(v.nullable(v.string()), 'Null while the server has not seen the chart played.'),
      artist: v.nullable(v.string()),
      playLevel: v.nullable(v.string()),
      laneMode: described(v.nullable(v.string()), 'Lane mode (`7keys`, `14keys`, ...), null while unknown.'),
    }),
  ),
  createdAt: epochMs('When the first run was accepted'),
});

const courseStageFigures = v.object({
  exScore: v.pipe(v.number(), v.integer()),
  noteCount: v.pipe(v.number(), v.integer()),
  missCount: described(v.pipe(v.number(), v.integer()), 'BP, with the notes the stage never judged.'),
  maxCombo: v.pipe(v.number(), v.integer()),
  judges: described(v.record(v.string(), v.number()), 'Judgment counts, with `fast` and `slow`.'),
  gaugeType: v.string(),
  gaugeFinal: described(v.number(), 'Gauge the stage ended on, in percent.'),
  cleared: v.boolean(),
});

export const courseScoreResponse = v.object({
  id: v.string(),
  courseFingerprint: v.string(),
  player: v.nullable(player),
  playedRuleset: playedRulesetSchema,
  gauge: v.string(),
  assisted: v.boolean(),
  assistFlags: v.array(v.string()),
  verification: described(v.string(), 'Lowest verification layer its stages passed (`L3`, `L4`, ...).'),
  stagesPlayed: described(v.pipe(v.number(), v.integer()), 'Stages the run played.'),
  createdAt: epochMs('When the run was accepted'),
  hidden: v.boolean(),
  results: v.array(
    v.object({
      ruleset: rulesetSchema,
      rulesetRevision: v.string(),
      exScore: v.pipe(v.number(), v.integer()),
      noteCount: v.pipe(v.number(), v.integer()),
      clearLamp,
      missCount: v.pipe(v.number(), v.integer()),
      maxCombo: v.pipe(v.number(), v.integer()),
      stagesPlayed: v.pipe(v.number(), v.integer()),
      trophy: v.nullable(v.string()),
      trophyRank: described(
        v.pipe(v.number(), v.integer()),
        'Where the trophy stands in the run’s course definition, easiest first: 1 for the first, 0 for none.',
      ),
      gaugeType: v.string(),
      gaugeFinal: described(v.number(), 'Gauge the course ended on, in percent.'),
      judges: described(v.record(v.string(), v.number()), 'Judgment counts over the stages played.'),
      stages: described(
        v.nullable(v.array(courseStageFigures)),
        'Each reached stage’s own figures, in order; null for runs stored before they were kept.',
      ),
      outcome: described(
        v.nullable(v.picklist(RESULT_OUTCOMES)),
        '`truncated` for figures judged only up to where the run stopped (ADR 0019); null for a ranked result.',
      ),
    }),
  ),
});

export const courseRankingResponse = v.object({
  ...rankingResponse.entries,
  entries: v.array(
    v.object({
      ...rankingEntry.entries,
      exScoreId: described(v.string(), 'The course run that set the best EX-Score.'),
      noteCount: described(
        v.pipe(v.number(), v.integer()),
        'Judgment notes of the course under this ruleset, the DJ LEVEL’s scale.',
      ),
      trophy: described(v.nullable(v.string()), 'The best trophy the player earned on the course, by name.'),
      trophyScoreId: described(v.nullable(v.string()), 'The course run that earned it.'),
    }),
  ),
});

export const myCourseRankResponse = v.object({
  ...myRankResponse.entries,
  trophy: described(v.nullable(v.string()), 'My best trophy on the course, by name.'),
  trophyScoreId: described(v.nullable(v.string()), 'The course run that earned it.'),
});

export const courseVisibilityBody = v.object({
  hidden: described(
    v.boolean(),
    'Hide the run (`true`): it leaves the course rankings, the personal bests, the figures and every list, and only its player can open it. `false` shows it again.',
  ),
});

export const courseRunsQuery = v.object({
  ruleset: rulesetSchema,
  player: v.optional(described(v.string(), 'Only this player’s runs, by handle; anonymous or not.')),
  anonymous: flagSchema('Include anonymous players’ runs.'),
  limit: v.optional(
    described(v.pipe(v.string(), v.toNumber(), v.integer(), v.minValue(1), v.maxValue(100)), 'Runs to return.'),
    '50',
  ),
});

export const courseRunsResponse = v.object({
  runs: v.array(
    v.object({
      id: v.string(),
      createdAt: epochMs('When the run was accepted'),
      courseFingerprint: v.string(),
      courseName: v.string(),
      courseKind: v.picklist(['grade', 'expert', 'nonstop']),
      stageCount: described(v.pipe(v.number(), v.integer()), 'Stages of the course.'),
      handle: v.string(),
      displayName: v.string(),
      anonymous: v.boolean(),
      avatarUrl: v.string(),
      playedRuleset: playedRulesetSchema,
      assisted: v.boolean(),
      hidden: described(v.boolean(), 'Hidden by its player: listed only to the player.'),
      exScore: v.pipe(v.number(), v.integer()),
      noteCount: v.pipe(v.number(), v.integer()),
      clearLamp,
      missCount: v.pipe(v.number(), v.integer()),
      stagesPlayed: described(v.pipe(v.number(), v.integer()), 'Stages reached under this ruleset.'),
      trophy: v.nullable(v.string()),
      rank: described(
        v.pipe(v.number(), v.integer()),
        'Where the run’s EX-Score stands among the other players’ bests on the course.',
      ),
      players: v.pipe(v.number(), v.integer()),
    }),
  ),
});
