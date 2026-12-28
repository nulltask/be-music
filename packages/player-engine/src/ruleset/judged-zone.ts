import type { RulesetJudgeIndex } from './judge.ts';

/**
 * The rules of a judged FREE ZONE (KaleidBeat's `SF`-`SI` objects) that both the live engine (`core/judge-core.ts`)
 * and the replay simulator (`replay/simulate.ts`) apply. They are pure functions of the zone and the press, so the two
 * judges cannot drift on them.
 *
 * A zone is one judged note of the scratch lane beside its column. The taps of that lane inside it are its inner
 * notes: a press that hits one counts towards the zone and is not judged itself. When the zone ends it is judged once,
 * through the selected ruleset's score and gauge tables.
 */

/** The scratch lane a zone drawn on the FREE ZONE column `column` is played on (`17` → `16`, `27` → `26`). */
export function judgedZoneLane(column: string): string | undefined {
  return column === '17' ? '16' : column === '27' ? '26' : undefined;
}

/**
 * Whether a press at `atUs` falls in a zone: from its start to `closeUs`, the last microsecond a note at the zone's
 * end could still be pressed. Such a press marks the zone pressed whatever it hits.
 */
export function isJudgedZoneOpen(zone: { startUs: number; closeUs: number }, atUs: number): boolean {
  return atUs >= zone.startUs && atUs <= zone.closeUs;
}

/**
 * Looks up the zone a time lies in, start and end included, among `zones` in the order they start: the first one
 * `accepts` takes, or any. A binary search finds where to look, so a chart's notes are not each compared with every zone.
 */
export function createZoneLookup<Z extends { readonly startUs: number; readonly endUs: number }>(
  zones: readonly Z[],
): (timeUs: number, accepts?: (zone: Z) => boolean) => Z | undefined {
  // The latest end among the zones up to each: it never goes back, so the zones that ended before a time come first.
  const latestEnds: number[] = [];
  for (const { endUs } of zones) latestEnds.push(Math.max(endUs, latestEnds.at(-1) ?? Number.NEGATIVE_INFINITY));
  return (timeUs, accepts) => {
    let index = 0;
    let end = zones.length;
    while (index < end) {
      const middle = (index + end) >> 1;
      if (latestEnds[middle]! < timeUs) index = middle + 1;
      else end = middle;
    }
    for (; index < zones.length && zones[index]!.startUs <= timeUs; index += 1) {
      const zone = zones[index]!;
      if (timeUs <= zone.endUs && accepts?.(zone) !== false) return zone;
    }
    return undefined;
  };
}

/**
 * The microsecond a zone is judged once time has moved past: its end, or the last miss deadline among the inner notes
 * not hit yet when that is later, and never later than `closeUs`. `pendingInnerDeadlinesUs` holds the miss deadline of
 * each inner note, `-Infinity` once the note was hit.
 */
export function judgedZoneDueUs(endUs: number, closeUs: number, pendingInnerDeadlinesUs: readonly number[]): number {
  let dueUs = endUs;
  for (const deadlineUs of pendingInnerDeadlinesUs) {
    if (deadlineUs > dueUs) dueUs = deadlineUs;
  }
  return Math.min(dueUs, closeUs);
}

/**
 * The judgment of a zone when it is judged (0 PGREAT, 1 GREAT, 4 missed POOR): a zone nobody pressed is missed, one
 * whose inner notes were all hit is a PGREAT, and any other pressed zone is a GREAT.
 */
export function judgedZoneJudge(pressed: boolean, hits: number, innerCount: number): 0 | 1 | 4 {
  if (!pressed) return 4;
  return hits >= innerCount ? 0 : 1;
}

/** Whether hitting an inner note with `judge` counts towards its zone: GOOD or better. A BAD only uses the note up. */
export function countsAsZoneHit(judge: RulesetJudgeIndex): boolean {
  return judge <= 2;
}

/**
 * What a press does once the ruleset has picked its note among the lane's notes and inner notes:
 *
 * - `inner`: it hit an inner note, which goes to that note's zone without a judgment.
 * - `silent`: inside a zone, a press that reaches no note charges no empty POOR, and one that would BAD a tap outside
 *   the zone's inner notes is not judged and leaves the tap unjudged.
 * - `judge`: everything else is judged as any press is.
 */
export function resolveZonePress(
  zoneOpen: boolean,
  candidate: 'none' | 'inner' | 'tap' | 'long',
  judge: RulesetJudgeIndex | undefined,
): 'inner' | 'silent' | 'judge' {
  if (candidate === 'inner') return 'inner';
  if (!zoneOpen) return 'judge';
  if (candidate === 'none') return 'silent';
  return candidate === 'tap' && judge === 3 ? 'silent' : 'judge';
}
