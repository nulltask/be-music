import type { GaugeType } from './gauge-type.ts';

/**
 * A gauge a single play runs on, as its ruleset names it: LR2's and the corrected HAZARD, then those only beatoraja or
 * That-Which-Must-Not-Be-Named names so, then plugout's EX variants. LR2's attack gauges keep their ids in a course.
 */
export type SingleGaugeId =
  | 'GROOVE'
  | 'EASY'
  | 'HARD'
  | 'DEATH'
  | 'DEATH-CORRECTED'
  | 'P-ATTACK'
  | 'G-ATTACK'
  | 'ASSIST-EASY'
  | 'ASSISTED-EASY'
  | 'NORMAL'
  | 'EX-HARD'
  | 'HAZARD'
  | 'EX-NORMAL'
  | 'EX-EASY'
  | 'EX-HAZARD';

/** A gauge only a course plays: beatoraja's class gauges, then LR2's and plugout's of grade and of other courses. */
export type CourseGaugeId =
  | 'CLASS'
  | 'EXCLASS'
  | 'EXHARDCLASS'
  | 'GRADE'
  | 'GRADE-EASY'
  | 'GRADE-HARD'
  | 'GRADE-DEATH'
  | 'GRADE-HAZARD'
  | 'GRADE-EX-HARD'
  | 'GRADE-EX-HAZARD'
  | 'COURSE'
  | 'COURSE-EASY'
  | 'COURSE-HARD'
  | 'COURSE-DEATH'
  | 'COURSE-HAZARD'
  | 'COURSE-EX-HARD'
  | 'COURSE-EX-HAZARD';

/** A gauge as its ruleset names it: what a play reports (`PlayerGaugeSummary.type`) and a replay records. */
export type GaugeId = SingleGaugeId | CourseGaugeId;

/** Any name a gauge goes by: its id, or the pick that plays it, which a host shows until the engine reports the id. */
export type GaugeName = GaugeId | GaugeType;

/** LR2's own six gauges: the ones its options, skins and records know. */
export type LR2GaugeType = 'GROOVE' | 'HARD' | 'DEATH' | 'EASY' | 'P-ATTACK' | 'G-ATTACK';

/** beatoraja's nine gauges (`GrooveGauge`): the six of a single play and a course's three class gauges. */
export type BeatorajaGaugeId =
  | 'ASSIST-EASY'
  | 'EASY'
  | 'NORMAL'
  | 'HARD'
  | 'EX-HARD'
  | 'HAZARD'
  | 'CLASS'
  | 'EXCLASS'
  | 'EXHARDCLASS';

/** What a gauge is, whichever ruleset plays it. The values a ruleset gives it are in its gauge tables. */
export interface GaugeTraits {
  /** It starts full and fails when it empties, as every course gauge does; a recovery gauge clears from a border. */
  readonly survival: boolean;
  /** The LR2 gauge it is nearest to: how an LR2 skin shows it, and LR2's record of a play names it. */
  readonly lr2: LR2GaugeType;
  /** The beatoraja gauge it is nearest to: how a beatoraja skin shows it. */
  readonly beatoraja: BeatorajaGaugeId;
}

/**
 * Every gauge id and every pick, with what tells one gauge from another. A gauge table's `id` is a {@link GaugeId}, so a
 * ruleset cannot play a gauge that is not described here, and whoever needs to know what kind of gauge an id is asks
 * {@link describeGauge} instead of keeping its own list of names.
 */
const GAUGES: Readonly<Record<GaugeName, GaugeTraits>> = {
  GROOVE: { survival: false, lr2: 'GROOVE', beatoraja: 'NORMAL' },
  EASY: { survival: false, lr2: 'EASY', beatoraja: 'EASY' },
  HARD: { survival: true, lr2: 'HARD', beatoraja: 'HARD' },
  DEATH: { survival: true, lr2: 'DEATH', beatoraja: 'HAZARD' },
  'DEATH-CORRECTED': { survival: true, lr2: 'DEATH', beatoraja: 'HAZARD' },
  // beatoraja has no attack gauges. LR2 gives a clear on either its HARD lamp.
  'P-ATTACK': { survival: true, lr2: 'P-ATTACK', beatoraja: 'HARD' },
  'G-ATTACK': { survival: true, lr2: 'G-ATTACK', beatoraja: 'HARD' },
  'ASSIST-EASY': { survival: false, lr2: 'EASY', beatoraja: 'ASSIST-EASY' },
  'ASSISTED-EASY': { survival: false, lr2: 'EASY', beatoraja: 'ASSIST-EASY' },
  NORMAL: { survival: false, lr2: 'GROOVE', beatoraja: 'NORMAL' },
  'EX-HARD': { survival: true, lr2: 'HARD', beatoraja: 'EX-HARD' },
  HAZARD: { survival: true, lr2: 'DEATH', beatoraja: 'HAZARD' },
  // plugout's EX variants. EX-GROOVE and EX-DEATH are the picks that play EX-NORMAL and EX-HAZARD.
  'EX-NORMAL': { survival: false, lr2: 'GROOVE', beatoraja: 'NORMAL' },
  'EX-GROOVE': { survival: false, lr2: 'GROOVE', beatoraja: 'NORMAL' },
  'EX-EASY': { survival: false, lr2: 'EASY', beatoraja: 'EASY' },
  'EX-HAZARD': { survival: true, lr2: 'DEATH', beatoraja: 'HAZARD' },
  'EX-DEATH': { survival: true, lr2: 'DEATH', beatoraja: 'HAZARD' },
  // A course's gauge follows the pick it comes from: GROOVE and EASY play beatoraja's CLASS, HARD its EXCLASS, and
  // EX-HARD and DEATH its EXHARDCLASS (`GrooveGauge.create`).
  CLASS: { survival: true, lr2: 'GROOVE', beatoraja: 'CLASS' },
  EXCLASS: { survival: true, lr2: 'HARD', beatoraja: 'EXCLASS' },
  EXHARDCLASS: { survival: true, lr2: 'DEATH', beatoraja: 'EXHARDCLASS' },
  GRADE: { survival: true, lr2: 'GROOVE', beatoraja: 'CLASS' },
  'GRADE-EASY': { survival: true, lr2: 'EASY', beatoraja: 'CLASS' },
  'GRADE-HARD': { survival: true, lr2: 'HARD', beatoraja: 'EXCLASS' },
  'GRADE-DEATH': { survival: true, lr2: 'DEATH', beatoraja: 'EXHARDCLASS' },
  'GRADE-HAZARD': { survival: true, lr2: 'DEATH', beatoraja: 'EXHARDCLASS' },
  'GRADE-EX-HARD': { survival: true, lr2: 'HARD', beatoraja: 'EXHARDCLASS' },
  'GRADE-EX-HAZARD': { survival: true, lr2: 'DEATH', beatoraja: 'EXHARDCLASS' },
  COURSE: { survival: true, lr2: 'GROOVE', beatoraja: 'CLASS' },
  'COURSE-EASY': { survival: true, lr2: 'EASY', beatoraja: 'CLASS' },
  'COURSE-HARD': { survival: true, lr2: 'HARD', beatoraja: 'EXCLASS' },
  'COURSE-DEATH': { survival: true, lr2: 'DEATH', beatoraja: 'EXHARDCLASS' },
  'COURSE-HAZARD': { survival: true, lr2: 'DEATH', beatoraja: 'EXHARDCLASS' },
  'COURSE-EX-HARD': { survival: true, lr2: 'HARD', beatoraja: 'EXHARDCLASS' },
  'COURSE-EX-HAZARD': { survival: true, lr2: 'DEATH', beatoraja: 'EXHARDCLASS' },
};

const GAUGE_TRAITS: ReadonlyMap<string, GaugeTraits> = new Map(Object.entries(GAUGES));

/**
 * What the gauge called `name` is: an id a play reported, or a pick without its source (`gaugePickType`). `undefined`
 * for a name this version does not know, which only a result stored by another version can hold.
 */
export function describeGauge(name: GaugeName): GaugeTraits;
export function describeGauge(name: string | undefined): GaugeTraits | undefined;
export function describeGauge(name: string | undefined): GaugeTraits | undefined {
  return name === undefined ? undefined : GAUGE_TRAITS.get(name);
}
