import { sql } from 'drizzle-orm';
export { notification, pushMute, pushSubscription } from '@be-music/service-notifications/schema';
import { PLAYED_RULESET_IDS, RESULT_OUTCOMES } from '../rulesets.ts';
import { MODERATION_ACTIONS, MODERATION_SUBJECTS } from '../moderation/actions.ts';
import type { CourseStageFigures } from '../courses/figures.ts';
import { type AnySQLiteColumn, index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

const timestamps = {
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .$onUpdate(() => new Date()),
};

// ---------------------------------------------------------------------------------------------------------------------
// Better Auth (core tables, the anonymous plugin's `is_anonymous`, and the passkey plugin's table)
// ---------------------------------------------------------------------------------------------------------------------

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  isAnonymous: integer('is_anonymous', { mode: 'boolean' }).default(false),
  passkeyCount: integer('passkey_count'),
  /** How many of the guests Accounts merged into this account have been merged here too (`mergeLinkedGuests`). */
  linkedGuestCount: integer('linked_guest_count').notNull().default(0),
  ...timestamps,
});

export const session = sqliteTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    token: text('token').notNull().unique(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    ...timestamps,
  },
  (table) => [index('session_user_id_idx').on(table.userId)],
);

export const account = sqliteTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp_ms' }),
    refreshTokenExpiresAt: integer('refresh_token_expires_at', { mode: 'timestamp_ms' }),
    scope: text('scope'),
    password: text('password'),
    ...timestamps,
  },
  (table) => [index('account_user_id_idx').on(table.userId)],
);

export const verification = sqliteTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    ...timestamps,
  },
  (table) => [index('verification_identifier_idx').on(table.identifier)],
);

export const passkey = sqliteTable(
  'passkey',
  {
    id: text('id').primaryKey(),
    name: text('name'),
    publicKey: text('public_key').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    credentialID: text('credential_id').notNull(),
    counter: integer('counter').notNull(),
    deviceType: text('device_type').notNull(),
    backedUp: integer('backed_up', { mode: 'boolean' }).notNull(),
    transports: text('transports'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }),
    aaguid: text('aaguid'),
  },
  (table) => [index('passkey_user_id_idx').on(table.userId), index('passkey_credential_id_idx').on(table.credentialID)],
);

// ---------------------------------------------------------------------------------------------------------------------
// Scoreboard
// ---------------------------------------------------------------------------------------------------------------------

/** The part of a profile a moderator hides. The handle stays: it names the account in URLs, and Accounts gives it. */
export interface WithheldProfile {
  displayName: string;
  avatarKey: string | null;
  bio: string;
  links: string[];
}

/**
 * Public identity of an account. `handle` is unique and changeable and names the account in URLs; it is stored in
 * lower case, so handles differing only in case are one handle (src/profiles.ts).
 */
export const profile = sqliteTable('profile', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  handle: text('handle').notNull().unique(),
  displayName: text('display_name').notNull(),
  /** Accounts avatar URL in OIDC deployments; a legacy R2 key only for standalone local development. */
  avatarKey: text('avatar_key'),
  /** The player's public Scoreboard bio. Accounts updates leave it alone. */
  bio: text('bio').notNull().default(''),
  links: text('links', { mode: 'json' }).$type<string[]>().notNull().default([]),
  /**
   * What the player's profile said when a moderator hid it, null while it is shown. The columns above then hold the
   * defaults, so whatever reads a profile shows nothing of it, and a change from Accounts is kept here
   * (src/moderation/profiles.ts).
   */
  withheld: text('withheld', { mode: 'json' }).$type<WithheldProfile>(),
  /** Whether other players may add this one as a rival (docs/scoreboard.md section 9). On by default. */
  allowRivals: integer('allow_rivals', { mode: 'boolean' }).notNull().default(true),
  ...timestamps,
});

/**
 * A rival: `userId` follows `rivalUserId`, one way and without approval (docs/scoreboard.md section 9). The rival is
 * not told. A player who does not allow rivals, or who blocks the follower, has no row pointing at them.
 */
export const rival = sqliteTable(
  'rival',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    rivalUserId: text('rival_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Where the player put this rival in their list, from 0; beatoraja's `RIVAL_<n>` target reads the n-th. */
    position: integer('position').notNull().default(0),
    createdAt: timestamps.createdAt,
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.rivalUserId] }),
    // The players following one player, to drop them when that player stops allowing rivals.
    index('rival_followed_idx').on(table.rivalUserId),
  ],
);

/** A block: `blockedUserId` cannot add `userId` as a rival, and loses them as one. */
export const rivalBlock = sqliteTable(
  'rival_block',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    blockedUserId: text('blocked_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: timestamps.createdAt,
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.blockedUserId] }),
    // Who blocks a player, when the player's account is merged or deleted.
    index('rival_block_blocked_idx').on(table.blockedUserId),
  ],
);

/**
 * Handles an account used before. Their URLs redirect to its current handle, and they stay with the account until
 * Accounts gives one to another account (`followProfile`).
 */
export const handleHistory = sqliteTable(
  'handle_history',
  {
    handle: text('handle').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: timestamps.createdAt,
  },
  // A player's former handles.
  (table) => [index('handle_history_user_idx').on(table.userId)],
);

/**
 * A chartset: the charts of one work, the original package's and the add-ons (差分), as BMS Search files them. `id` is
 * BMS Search's id for the work (docs/scoreboard.md section 7).
 */
export const chartset = sqliteTable('chartset', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  /** The event the work was entered in (BMS Search's "exhibition"), if any. */
  event: text('event'),
  ...timestamps,
});

/**
 * A chart, keyed by its chart fingerprint. `playFingerprints` lists the play fingerprints verified to be outcomes of
 * the chart (JSON array). `status` is `provisional` until the chart qualifies for public listing.
 */
export const chart = sqliteTable(
  'chart',
  {
    chartFingerprint: text('chart_fingerprint').primaryKey(),
    title: text('title'),
    artist: text('artist'),
    // What the first replay of the chart said about it. Null for charts registered before these were kept.
    subtitle: text('subtitle'),
    genre: text('genre'),
    /** `#PLAYLEVEL` / bmson `info.level` as written, and `#DIFFICULTY` (1 BEGINNER .. 5 INSANE), from a replay. */
    playLevel: text('play_level'),
    difficulty: integer('difficulty'),
    sourceFormat: text('source_format', { enum: ['bms', 'bmson', 'lrx'] }),
    laneMode: text('lane_mode'),
    /** Raw `#TOTAL` / bmson `info.total`, when the chart wrote one. */
    total: real('total'),
    /** Long-note mode: 1 LN, 2 CN, 3 HCN, 4 HLN. */
    lnMode: integer('ln_mode'),
    /**
     * Whether a play of the chart had long notes (FREE ZONE notes aside). Null for charts registered before this was
     * kept, until their next play; a later play with long notes sets it, as `#RANDOM` outcomes can differ.
     */
    hasLongNotes: integer('has_long_notes', { mode: 'boolean' }),
    /** Judgment rank as the replay carried it: the window percentage and the raw `#RANK` / `#DEFEXRANK`. */
    judgeRank: text('judge_rank', { mode: 'json' }).$type<{
      percent: number;
      sourceRank?: number;
      sourceExRank?: number;
    }>(),
    noteCount: integer('note_count').notNull(),
    /** The chartset BMS Search files the chart under; null while unknown or unlinked. */
    chartsetId: text('chartset_id').references(() => chartset.id),
    /** Whether the chart came in the work's package or as an add-on (差分), per BMS Search. */
    packType: text('pack_type', { enum: ['included', 'additional'] }),
    /** When BMS Search last answered about the chart; null until it has. What is due to be asked again goes by it. */
    chartsetCheckedAt: integer('chartset_checked_at', { mode: 'timestamp_ms' }),
    /** When BMS Search was last asked about the chart, answered or not. The charts due are asked in this order. */
    chartsetAskedAt: integer('chartset_asked_at', { mode: 'timestamp_ms' }),
    playFingerprints: text('play_fingerprints', { mode: 'json' }).$type<string[]>().notNull(),
    documentKey: text('document_key').notNull(),
    status: text('status', { enum: ['provisional', 'listed'] })
      .notNull()
      .default('provisional'),
    ...timestamps,
  },
  (table) => [
    index('chart_chartset_idx').on(table.chartsetId),
    index('chart_chartset_asked_idx').on(table.chartsetAskedAt),
  ],
);

/**
 * The chart each known chart file (by its `sha256` or `md5`) is, many files to one chart. A client only claims what
 * file it played ({@link chartFileClaim}), so a file is listed here once that is confirmed: by the players who claim it,
 * or by the Registry, which reads the file itself and overrides them (src/scores/chart-files.ts).
 */
export const confirmedChartFile = sqliteTable(
  'confirmed_chart_file',
  {
    kind: text('kind', { enum: ['sha256', 'md5'] }).notNull(),
    hash: text('hash').notNull(),
    chartFingerprint: text('chart_fingerprint')
      .notNull()
      .references(() => chart.chartFingerprint, { onDelete: 'cascade' }),
    confirmedBy: text('confirmed_by', { enum: ['players', 'registry'] }).notNull(),
    /** When the file was found to be this chart; a chart confirmed since its last BMS Search lookup is asked again. */
    confirmedAt: integer('confirmed_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.kind, table.hash] }),
    // Every chart page reads the confirmed files of its chart, for the links to it elsewhere.
    index('confirmed_chart_file_chart_idx').on(table.chartFingerprint),
  ],
);

/** The chart a player's client says a chart file is: one claim a player for each file, the latest. */
export const chartFileClaim = sqliteTable(
  'chart_file_claim',
  {
    kind: text('kind', { enum: ['sha256', 'md5'] }).notNull(),
    hash: text('hash').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    chartFingerprint: text('chart_fingerprint')
      .notNull()
      .references(() => chart.chartFingerprint, { onDelete: 'cascade' }),
    /** When the Registry was last asked about the file; null until it has been. */
    registryCheckedAt: integer('registry_checked_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    primaryKey({ columns: [table.kind, table.hash, table.userId] }),
    // A player's files of a chart, and all their files when the account is merged or signs up.
    index('chart_file_claim_user_idx').on(table.userId, table.chartFingerprint),
    index('chart_file_claim_checked_idx').on(table.registryCheckedAt),
    // The files of a chart, which every accepted play asks the Registry about.
    index('chart_file_claim_chart_idx').on(table.chartFingerprint),
  ],
);

/** One accepted play. Its per-ruleset figures live in `score_result`. */
export const score = sqliteTable(
  'score',
  {
    id: text('id').primaryKey(),
    /** Internal observation only. A match does not establish who recorded the inputs. */
    inputSignature: text('input_signature'),
    matchingScoreId: text('matching_score_id').references((): AnySQLiteColumn => score.id, { onDelete: 'set null' }),
    submissionId: text('submission_id').notNull().unique(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    chartFingerprint: text('chart_fingerprint')
      .notNull()
      .references(() => chart.chartFingerprint),
    playFingerprint: text('play_fingerprint').notNull(),
    /**
     * The chart file the play came from, as its client reported it (`chart.sha256` / `chart.md5` of the replay).
     * One chart fingerprint can cover several files (re-saves, re-encodes); rankings can be narrowed to one of them.
     * Null when the replay carried no hash.
     */
    fileSha256: text('file_sha256'),
    fileMd5: text('file_md5'),
    /** How long the play ran, in milliseconds: to the last note's end or the last input, whichever is later. */
    durationMs: integer('duration_ms'),
    /**
     * The lane arrangement the play used (`RANDOM`, `MIRROR / RANDOM` for the two sides of a double play, ` FLIP`
     * appended for a swapped double play), `OFF` for none.
     */
    laneOption: text('lane_option'),
    /**
     * Whether the play's chart is a KaleidBeat `.bmd` file (`chart.bmd` of the replay), whose sounds a synthesizer may
     * render. Such a play is ranked like any other; the pages mark it.
     */
    bmd: integer('bmd', { mode: 'boolean' }).notNull().default(false),
    playedRuleset: text('played_ruleset', { enum: PLAYED_RULESET_IDS }).notNull(),
    gauge: text('gauge').notNull(),
    assisted: integer('assisted', { mode: 'boolean' }).notNull(),
    assistFlags: text('assist_flags', { mode: 'json' }).$type<string[]>().notNull(),
    /** Highest verification layer the play passed (`L3`, `L4`, ... — docs/scoreboard.md section 5.3). */
    verification: text('verification').notNull(),
    recordedBy: text('recorded_by', { mode: 'json' }).$type<Record<string, string>>(),
    submittedBy: text('submitted_by'),
    /**
     * The `User-Agent` header of the submission (`submittingUserAgent`), for bug triage. Kept from the API and the pages.
     * Null for plays sent without one or before it was recorded.
     */
    userAgent: text('user_agent'),
    serverEngine: text('server_engine').notNull(),
    replayKey: text('replay_key').notNull(),
    /** R2 key of the play's share card (`cards/scores/{scoreId}/{sha256}.{ext}`), drawn by the player's browser. */
    cardKey: text('card_key'),
    replayVisibility: text('replay_visibility', { enum: ['public', 'private'] })
      .notNull()
      .default('public'),
    device: text('device').notNull().default('unknown'),
    /** A moderator hold prevents the owner from showing the score again. */
    moderated: integer('moderated', { mode: 'boolean' }).notNull().default(false),
    /** Hidden by its player's suspension alone: shown again when the suspension is lifted (src/moderation/suspension.ts). */
    withheld: integer('withheld', { mode: 'boolean' }).notNull().default(false),
    /**
     * Hidden by its player, by a moderator (`moderated`) or by its player's suspension (`withheld`): kept, but out of
     * the rankings, the personal bests, the figures and every list, and shown to no other player. Only what its player
     * hid can its player show again.
     */
    hidden: integer('hidden', { mode: 'boolean' }).notNull().default(false),
    /**
     * Why the play is stored but not ranked (`tempo`: played at another tempo; `course-stage`: a course stage sent on
     * its own; `bmson-total`: zero-total no-recovery; `no-save`: an option whose source saves no data from the play,
     * #602), null for a ranked play. Like a hidden play, it stays out of the rankings, the personal bests, the figures
     * and every list; unlike one, its page still opens for anyone the replay setting allows.
     */
    unranked: text('unranked', { enum: ['tempo', 'course-stage', 'bmson-total', 'no-save'] }),
    ...timestamps,
  },
  (table) => [
    index('score_input_signature_idx')
      .on(table.inputSignature, table.userId, table.id)
      .where(sql`${table.inputSignature} is not null`),
    index('score_matching_score_idx')
      .on(table.matchingScoreId)
      .where(sql`${table.matchingScoreId} is not null`),
    index('score_user_chart_idx').on(table.userId, table.chartFingerprint),
    index('score_chart_file_idx').on(table.chartFingerprint, table.fileSha256),
    // The plays moderators hold, for their list.
    index('score_moderated_idx')
      .on(table.updatedAt)
      .where(sql`${table.moderated} = 1`),
    // The newest plays (the top page) and a player's newest plays. `id` breaks ties as the lists order them, so the
    // top page walks this index newest-first and stops at its page instead of sorting every play.
    index('score_created_idx').on(table.createdAt, table.id),
    index('score_user_created_idx').on(table.userId, table.createdAt),
    // Both are empty: a submission records the length and the lane option. No query uses them; a later migration drops them.
    index('score_pending_backfill_idx')
      .on(table.durationMs)
      .where(sql`${table.durationMs} is null`),
    index('score_pending_lane_option_idx')
      .on(table.laneOption)
      .where(sql`${table.laneOption} is null`),
  ],
);

/** What every report holds besides its subject: one per reporter and subject, open until a moderator resolves it. */
const reportColumns = {
  reporterId: text('reporter_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  reason: text('reason').notNull(),
  createdAt: timestamps.createdAt,
  resolvedAt: integer('resolved_at', { mode: 'timestamp_ms' }),
  resolvedBy: text('resolved_by'),
};

export const scoreReport = sqliteTable(
  'score_report',
  {
    scoreId: text('score_id')
      .notNull()
      .references(() => score.id, { onDelete: 'cascade' }),
    ...reportColumns,
  },
  (t) => [
    primaryKey({ columns: [t.scoreId, t.reporterId] }),
    index('open_report_idx').on(t.resolvedAt, t.createdAt),
    index('score_report_reporter_idx').on(t.reporterId),
  ],
);

/** A report of a player's profile: their name, icon, bio or links. */
export const playerReport = sqliteTable(
  'player_report',
  {
    playerId: text('player_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    ...reportColumns,
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.reporterId] }),
    index('player_report_open_idx').on(t.resolvedAt, t.createdAt),
    index('player_report_reporter_idx').on(t.reporterId),
  ],
);

/**
 * A suspended player: they submit no plays, and every play of theirs is hidden (`score.withheld`) until a moderator
 * lifts the suspension.
 */
export const playerSuspension = sqliteTable('player_suspension', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  createdAt: timestamps.createdAt,
});

/** What a moderator did, when and why. Written with the change itself, and never changed. */
export const moderationAction = sqliteTable(
  'moderation_action',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    action: text('action', { enum: MODERATION_ACTIONS }).notNull(),
    /** What was acted on: a play, a course run, or the player themselves. */
    subjectKind: text('subject_kind', { enum: MODERATION_SUBJECTS }).notNull(),
    subjectId: text('subject_id').notNull(),
    /** The player it is about, whose deleted account takes its history along. */
    playerId: text('player_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    moderatorId: text('moderator_id').notNull(),
    /** The moderator's reason, for moderators only. Empty when a report already says why. */
    note: text('note').notNull().default(''),
    createdAt: timestamps.createdAt,
  },
  (t) => [index('moderation_action_player_idx').on(t.playerId)],
);

/** The figures of one score under one ruleset (every play is simulated under each ranked ruleset). */
export const scoreResult = sqliteTable(
  'score_result',
  {
    scoreId: text('score_id')
      .notNull()
      .references(() => score.id, { onDelete: 'cascade' }),
    ruleset: text('ruleset', { enum: PLAYED_RULESET_IDS }).notNull(),
    rulesetRevision: text('ruleset_revision').notNull(),
    exScore: integer('ex_score').notNull(),
    noteCount: integer('note_count').notNull(),
    clearLamp: integer('clear_lamp').notNull(),
    missCount: integer('miss_count').notNull(),
    maxCombo: integer('max_combo').notNull(),
    gaugeType: text('gauge_type').notNull(),
    /** Gauge at the end of the play, in percent. Null for plays stored before it was recorded. */
    gaugeFinal: real('gauge_final'),
    /** Chart-time decile of the first survival gauge failure, zero based. */
    failureSegment: integer('failure_segment'),
    judges: text('judges', { mode: 'json' }).$type<Record<string, number>>().notNull(),
    /**
     * `truncated` when the play stopped where its played gauge emptied and this ruleset's gauge would have carried on: its
     * figures go only up to that point, and it moves no personal best (ADR 0019). Null for a play judged in
     * full. A ruleset the play cannot be judged under ("not simulated") has no row.
     */
    outcome: text('outcome', { enum: RESULT_OUTCOMES }),
  },
  (table) => [primaryKey({ columns: [table.scoreId, table.ruleset] })],
);

/** Personal bests per player, chart, ruleset and assist class, beatoraja style (docs/scoreboard.md section 6). */
export const bestScore = sqliteTable(
  'best_score',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    chartFingerprint: text('chart_fingerprint')
      .notNull()
      .references(() => chart.chartFingerprint),
    ruleset: text('ruleset', { enum: PLAYED_RULESET_IDS }).notNull(),
    assisted: integer('assisted', { mode: 'boolean' }).notNull(),
    bestEx: integer('best_ex').notNull(),
    bestExScoreId: text('best_ex_score_id').notNull(),
    bestExAt: integer('best_ex_at', { mode: 'timestamp_ms' }).notNull(),
    bestLamp: integer('best_lamp').notNull(),
    bestLampScoreId: text('best_lamp_score_id').notNull(),
    minMiss: integer('min_miss').notNull(),
    minMissScoreId: text('min_miss_score_id').notNull(),
    playCount: integer('play_count').notNull(),
    /** Whether the player played under this ruleset at least once (the "played under this ruleset" filter). */
    playedHere: integer('played_here', { mode: 'boolean' }).notNull().default(false),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.chartFingerprint, table.ruleset, table.assisted] }),
    index('best_score_ranking_idx').on(table.chartFingerprint, table.ruleset, table.assisted, table.bestEx),
  ],
);

// ---------------------------------------------------------------------------------------------------------------------
// Courses (docs/scoreboard.md section 6.1)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * A course, keyed by its course fingerprint (`bmcourse0:…`, `computeCourseFingerprint`): its kind, its constraints and
 * its stages' chart fingerprints in order. The name is the one the first run was submitted with; the same course read
 * from another source (a `.lr2crs`, a beatoraja file, a table) shares the row whatever it is called there.
 */
export const course = sqliteTable('course', {
  courseFingerprint: text('course_fingerprint').primaryKey(),
  name: text('name').notNull(),
  kind: text('kind', { enum: ['grade', 'expert', 'nonstop'] }).notNull(),
  /** The constraints as the fingerprint reads them: normalized and sorted (JSON array). */
  constraints: text('constraints', { mode: 'json' }).$type<string[]>().notNull(),
  /** Each stage's chart fingerprint, in order (JSON array). */
  stageChartFingerprints: text('stage_chart_fingerprints', { mode: 'json' }).$type<string[]>().notNull(),
  ...timestamps,
});

/** One accepted course run. Its per-ruleset figures live in `course_score_result`; it creates no chart scores. */
export const courseScore = sqliteTable(
  'course_score',
  {
    id: text('id').primaryKey(),
    /** Internal observation only. A match does not establish who recorded the inputs. */
    inputSignature: text('input_signature'),
    matchingScoreId: text('matching_score_id').references((): AnySQLiteColumn => courseScore.id, {
      onDelete: 'set null',
    }),
    submissionId: text('submission_id').notNull().unique(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    courseFingerprint: text('course_fingerprint')
      .notNull()
      .references(() => course.courseFingerprint),
    playedRuleset: text('played_ruleset', { enum: PLAYED_RULESET_IDS }).notNull(),
    /** The gauge the player picked on the last stage played, which the course lamp follows. */
    gauge: text('gauge').notNull(),
    assisted: integer('assisted', { mode: 'boolean' }).notNull(),
    assistFlags: text('assist_flags', { mode: 'json' }).$type<string[]>().notNull(),
    /** The lowest verification layer its stages passed (`L3`, `L4`, ...). */
    verification: text('verification').notNull(),
    /** Stages the run played; the rest were never reached. */
    stagesPlayed: integer('stages_played').notNull(),
    recordedBy: text('recorded_by', { mode: 'json' }).$type<Record<string, string>>(),
    submittedBy: text('submitted_by'),
    /** As `score.userAgent`. */
    userAgent: text('user_agent'),
    serverEngine: text('server_engine').notNull(),
    replayKey: text('replay_key').notNull(),
    /** R2 key of the run's share card (`cards/course-scores/{courseScoreId}/{sha256}.{ext}`), as `score.cardKey`. */
    cardKey: text('card_key'),
    /** A moderator's hold, as `score.moderated`. */
    moderated: integer('moderated', { mode: 'boolean' }).notNull().default(false),
    /** Hidden by its player's suspension alone, as `score.withheld`. */
    withheld: integer('withheld', { mode: 'boolean' }).notNull().default(false),
    /** As `score.hidden`. */
    hidden: integer('hidden', { mode: 'boolean' }).notNull().default(false),
    /**
     * Why the run is stored but not ranked, as `score.unranked` (`tempo`: a stage at another tempo; `unreleased`: a
     * course with `release: false`; `bmson-total`: zero-total no-recovery; `assist`: a run with an assisted stage, #602),
     * null for a ranked run.
     */
    unranked: text('unranked', { enum: ['tempo', 'unreleased', 'bmson-total', 'assist'] }),
    ...timestamps,
  },
  (table) => [
    index('course_score_input_signature_idx')
      .on(table.inputSignature, table.userId, table.id)
      .where(sql`${table.inputSignature} is not null`),
    index('course_score_matching_score_idx')
      .on(table.matchingScoreId)
      .where(sql`${table.matchingScoreId} is not null`),
    index('course_score_user_course_idx').on(table.userId, table.courseFingerprint),
    index('course_score_course_created_idx').on(table.courseFingerprint, table.createdAt),
    index('course_score_moderated_idx')
      .on(table.updatedAt)
      .where(sql`${table.moderated} = 1`),
    // The latest course runs, everyone's and one player's (`loadRecentCourseRuns`).
    index('course_score_created_idx').on(table.createdAt, table.id),
    index('course_score_user_created_idx').on(table.userId, table.createdAt),
  ],
);

/** A report of a course run, as `scoreReport` of a play. */
export const courseScoreReport = sqliteTable(
  'course_score_report',
  {
    courseScoreId: text('course_score_id')
      .notNull()
      .references(() => courseScore.id, { onDelete: 'cascade' }),
    ...reportColumns,
  },
  (t) => [
    primaryKey({ columns: [t.courseScoreId, t.reporterId] }),
    index('course_score_report_open_idx').on(t.resolvedAt, t.createdAt),
    index('course_score_report_reporter_idx').on(t.reporterId),
  ],
);

/** The figures of one course run under one ruleset (every run is simulated under all three). */
export const courseScoreResult = sqliteTable(
  'course_score_result',
  {
    courseScoreId: text('course_score_id')
      .notNull()
      .references(() => courseScore.id, { onDelete: 'cascade' }),
    ruleset: text('ruleset', { enum: PLAYED_RULESET_IDS }).notNull(),
    rulesetRevision: text('ruleset_revision').notNull(),
    exScore: integer('ex_score').notNull(),
    /** Judgment notes over every stage, reached or not. */
    noteCount: integer('note_count').notNull(),
    clearLamp: integer('clear_lamp').notNull(),
    /** BP, with every note the run never judged. */
    missCount: integer('miss_count').notNull(),
    maxCombo: integer('max_combo').notNull(),
    /** Stages reached under this ruleset (a stage can empty one ruleset's gauge and not another's). */
    stagesPlayed: integer('stages_played').notNull(),
    /** The best trophy the run earned, by name. */
    trophy: text('trophy'),
    /**
     * Where that trophy stands in the run's course definition, which lists its trophies easiest first: 1 for the first,
     * 0 for none (`courseTrophyRank`). It orders the trophies of one course's runs for the trophy best.
     */
    trophyRank: integer('trophy_rank').notNull().default(0),
    /** Each reached stage's own figures, in order (`CourseStageFigures`); null for runs stored before they were kept. */
    stages: text('stages', { mode: 'json' }).$type<CourseStageFigures[]>(),
    gaugeType: text('gauge_type').notNull(),
    gaugeFinal: real('gauge_final').notNull(),
    judges: text('judges', { mode: 'json' }).$type<Record<string, number>>().notNull(),
    /** `truncated` when the run stopped at a failed stage this ruleset's gauge would have survived; see `score_result`. */
    outcome: text('outcome', { enum: RESULT_OUTCOMES }),
  },
  (table) => [primaryKey({ columns: [table.courseScoreId, table.ruleset] })],
);

/** Personal bests per player, course, ruleset and assist class, beatoraja style, as `best_score` keeps them for charts. */
export const courseBestScore = sqliteTable(
  'course_best_score',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    courseFingerprint: text('course_fingerprint')
      .notNull()
      .references(() => course.courseFingerprint),
    ruleset: text('ruleset', { enum: PLAYED_RULESET_IDS }).notNull(),
    assisted: integer('assisted', { mode: 'boolean' }).notNull(),
    bestEx: integer('best_ex').notNull(),
    bestExScoreId: text('best_ex_score_id').notNull(),
    bestExAt: integer('best_ex_at', { mode: 'timestamp_ms' }).notNull(),
    bestLamp: integer('best_lamp').notNull(),
    bestLampScoreId: text('best_lamp_score_id').notNull(),
    minMiss: integer('min_miss').notNull(),
    minMissScoreId: text('min_miss_score_id').notNull(),
    /** The best trophy, by name, and the run that earned it; null until a run earns one. */
    bestTrophy: text('best_trophy'),
    /** `course_score_result.trophy_rank` of the best trophy: 0 for none. */
    bestTrophyRank: integer('best_trophy_rank').notNull().default(0),
    bestTrophyScoreId: text('best_trophy_score_id'),
    playCount: integer('play_count').notNull(),
    /** Whether the player ran the course under this ruleset at least once. */
    playedHere: integer('played_here', { mode: 'boolean' }).notNull().default(false),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.courseFingerprint, table.ruleset, table.assisted] }),
    index('course_best_score_ranking_idx').on(table.courseFingerprint, table.ruleset, table.assisted, table.bestEx),
  ],
);

/** External subjects are scoped to their issuer; never link users by email. */
export const oidcIdentity = sqliteTable(
  'oidc_identity',
  {
    issuer: text('issuer').notNull(),
    subject: text('subject').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
  },
  (table) => [primaryKey({ columns: [table.issuer, table.subject] }), index('oidc_identity_user_idx').on(table.userId)],
);

/**
 * A BMS difficulty table the Scoreboard follows (docs/scoreboard.md section 7): its header, refreshed from its site.
 * `id` is the Scoreboard's own slug for it (`src/tables/sources.ts`).
 */
export const difficultyTable = sqliteTable('difficulty_table', {
  id: text('id').primaryKey(),
  /** The page players share; its `bmstable` meta names the header. */
  sourceURL: text('source_url').notNull(),
  name: text('name').notNull(),
  symbol: text('symbol').notNull().default(''),
  /** The header's `level_order`; levels it leaves out follow in the order the entries first name them. */
  levelOrder: text('level_order', { mode: 'json' })
    .$type<string[]>()
    .notNull()
    .default(sql`'[]'`),
  entryCount: integer('entry_count').notNull().default(0),
  /** When the table was last asked for, read or not. */
  checkedAt: integer('checked_at', { mode: 'timestamp_ms' }),
  /** When its entries were last stored. */
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
  /** Why the last read failed; null after a read that worked. */
  error: text('error'),
});

/** One chart of a difficulty table, named by its file hashes as the table's `data.json` names it. */
export const difficultyTableEntry = sqliteTable(
  'difficulty_table_entry',
  {
    tableId: text('table_id')
      .notNull()
      .references(() => difficultyTable.id, { onDelete: 'cascade' }),
    /** The entry's place in `data.json`. */
    position: integer('position').notNull(),
    md5: text('md5'),
    sha256: text('sha256'),
    level: text('level').notNull(),
    title: text('title').notNull().default(''),
    artist: text('artist').notNull().default(''),
  },
  (table) => [
    primaryKey({ columns: [table.tableId, table.position] }),
    index('difficulty_table_entry_level_idx').on(table.tableId, table.level),
    index('difficulty_table_entry_md5_idx').on(table.md5),
    index('difficulty_table_entry_sha256_idx').on(table.sha256),
  ],
);

/**
 * An event: a ranking over a few charts and a period, joined through its link (docs/scoreboard.md section 9.1). It is
 * not listed anywhere; whoever has the link can read it and join. `id` is the unguessable part of the link.
 */
export const event = sqliteTable(
  'event',
  {
    id: text('id').primaryKey(),
    ownerUserId: text('owner_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    /** The ruleset the event ranks under. */
    ruleset: text('ruleset', { enum: PLAYED_RULESET_IDS }).notNull(),
    /** Plays accepted from `startsAt` up to, not including, `endsAt` count. */
    startsAt: integer('starts_at', { mode: 'timestamp_ms' }).notNull(),
    endsAt: integer('ends_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: timestamps.createdAt,
  },
  (table) => [index('event_owner_idx').on(table.ownerUserId)],
);

/** The charts of an event, in the order its owner gave them. */
export const eventChart = sqliteTable(
  'event_chart',
  {
    eventId: text('event_id')
      .notNull()
      .references(() => event.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    chartFingerprint: text('chart_fingerprint')
      .notNull()
      .references(() => chart.chartFingerprint),
  },
  (table) => [primaryKey({ columns: [table.eventId, table.position] })],
);

/** A player who joined an event. Only their plays are ranked in it. */
export const eventEntry = sqliteTable(
  'event_entry',
  {
    eventId: text('event_id')
      .notNull()
      .references(() => event.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: timestamps.createdAt,
  },
  (table) => [primaryKey({ columns: [table.eventId, table.userId] }), index('event_entry_user_idx').on(table.userId)],
);
