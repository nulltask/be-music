/** What moderators act on and report: a play, a course run, or a player. Stored, so the names never change. */
export const MODERATION_SUBJECTS = ['score', 'course-score', 'player'] as const;

export type ModerationSubject = (typeof MODERATION_SUBJECTS)[number];

/** The subjects that are plays: those a moderator holds. */
export type PlaySubject = Exclude<ModerationSubject, 'player'>;

/** What a moderator can do (docs/scoreboard.md section 12). Stored in the history, so the names never change. */
export const MODERATION_ACTIONS = [
  'hold',
  'release',
  'dismiss',
  'hide-profile',
  'show-profile',
  'suspend',
  'lift-suspension',
] as const;

export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

/** The longest reason of a report, and the longest note of a moderator, in characters. */
export const MAX_REASON_LENGTH = 500;
