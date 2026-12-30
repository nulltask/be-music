import { eq } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import {
  CLEAR_LAMPS,
  clearLampRank,
  compareClearLampRanks,
  RULESET_REVISIONS,
  type ClearLamp,
} from '@be-music/player-engine/ruleset';
import { openDatabase, type Database } from '../db/client.ts';
import {
  bestScore,
  chart,
  course,
  courseBestScore,
  courseScore,
  courseScoreResult,
  score,
  scoreResult,
  user,
} from '../db/schema.ts';
import { startTestBindings } from '../test-support/support.ts';
import { improvedBests, recomputeBests } from './bests.ts';

let db: Database;
let dispose: () => Promise<void>;
beforeAll(async () => {
  const bindings = await startTestBindings();
  dispose = bindings.dispose;
  db = openDatabase(bindings.env.DB);
});
afterAll(() => dispose());

/** A generator of repeatable random numbers (mulberry32). */
function randomFrom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
}

type Kind = 'chart' | 'course';
const keyOf = (...parts: Array<string | boolean>): string => parts.join(' ');

const RULESETS = ['lr2', 'beatoraja'] as const;
const USERS = ['alice', 'bob'];
const FINGERPRINTS = ['one', 'two'];
const TROPHIES = [null, 'bronzemedal', 'silvermedal', 'goldmedal'];

/** Few distinct values each, so that most plays tie with another in something, times included. */
function randomPlay(random: (below: number) => number, index: number) {
  return {
    id: `play-${String(random(1000)).padStart(3, '0')}-${index}`,
    userId: USERS[random(2)]!,
    fingerprint: FINGERPRINTS[random(2)]!,
    assisted: random(4) === 0,
    playedRuleset: RULESETS[random(2)]!,
    hidden: random(5) === 0,
    unranked: random(8) === 0 ? ('tempo' as const) : null,
    createdAt: new Date(random(12)),
    results: RULESETS.filter(() => random(8) > 0).map((ruleset) => {
      const trophyRank = random(TROPHIES.length);
      return {
        ruleset,
        rulesetRevision: random(8) === 0 ? `${ruleset}/earlier` : RULESET_REVISIONS[ruleset],
        exScore: random(4),
        // Rank 99 stands for one a later version stores.
        clearLamp: [...CLEAR_LAMPS.map(clearLampRank), 99][random(CLEAR_LAMPS.length + 1)]!,
        missCount: random(4),
        outcome: random(8) === 0 ? ('truncated' as const) : null,
        // A run can also earn a trophy its course does not list: it ranks 0.
        trophy: trophyRank === 0 && random(2) === 0 ? 'unlisted' : TROPHIES[trophyRank]!,
        trophyRank,
      };
    }),
  };
}
type Play = ReturnType<typeof randomPlay>;

/** A best row, without its key and the time it was computed. */
interface Bests {
  bestEx: number;
  bestExScoreId: string;
  bestExAt: Date;
  bestLamp: number;
  bestLampScoreId: string;
  minMiss: number;
  minMissScoreId: string;
  bestTrophy: string | null;
  bestTrophyRank: number;
  bestTrophyScoreId: string | null;
  playCount: number;
  playedHere: boolean;
}

/** `row` with a play's result folded in: only a strictly better figure replaces a best. */
function fold(row: Bests | undefined, { id, createdAt, playedRuleset }: Play, result: Play['results'][number]): Bests {
  const ex = row === undefined || result.exScore > row.bestEx;
  const lamp = row === undefined || compareClearLampRanks(result.clearLamp, row.bestLamp) > 0;
  const miss = row === undefined || result.missCount < row.minMiss;
  const trophy = result.trophyRank > (row?.bestTrophyRank ?? 0);
  return {
    bestEx: ex ? result.exScore : row.bestEx,
    bestExScoreId: ex ? id : row.bestExScoreId,
    bestExAt: ex ? createdAt : row.bestExAt,
    bestLamp: lamp ? result.clearLamp : row.bestLamp,
    bestLampScoreId: lamp ? id : row.bestLampScoreId,
    minMiss: miss ? result.missCount : row.minMiss,
    minMissScoreId: miss ? id : row.minMissScoreId,
    bestTrophy: trophy ? result.trophy : (row?.bestTrophy ?? null),
    bestTrophyRank: trophy ? result.trophyRank : (row?.bestTrophyRank ?? 0),
    bestTrophyScoreId: trophy ? id : (row?.bestTrophyScoreId ?? null),
    playCount: (row?.playCount ?? 0) + 1,
    playedHere: row?.playedHere === true || playedRuleset === result.ruleset,
  };
}

const NO_TROPHY = { bestTrophy: null, bestTrophyRank: 0, bestTrophyScoreId: null };

/** The best rows of `plays`, by key: the results that count, folded in the order the plays were accepted. */
function foldBests(kind: Kind, plays: readonly Play[]): Map<string, Bests> {
  const rows = new Map<string, Bests>();
  const accepted = plays
    .filter((play) => !play.hidden && play.unranked === null)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
  for (const play of accepted) {
    for (const result of play.results) {
      if (result.outcome !== null || result.rulesetRevision !== RULESET_REVISIONS[result.ruleset]) continue;
      const key = keyOf(play.userId, play.fingerprint, result.ruleset, play.assisted);
      // A chart has no trophies.
      rows.set(key, { ...fold(rows.get(key), play, result), ...(kind === 'chart' ? NO_TROPHY : {}) });
    }
  }
  return rows;
}

/** Replaces every stored play with `plays`. */
async function store(kind: Kind, plays: readonly Play[]): Promise<void> {
  const stored = { gauge: 'GROOVE', assistFlags: [], verification: 'L4', serverEngine: 'e', replayKey: 'r' };
  const judged = { noteCount: 10, maxCombo: 0, gaugeType: 'GROOVE', gaugeFinal: 0, judges: {} };
  const statements = plays.flatMap(({ fingerprint, results, ...play }): BatchItem<'sqlite'>[] => {
    const common = { ...stored, ...play, submissionId: play.id };
    if (kind === 'course')
      return [
        db.insert(courseScore).values({ ...common, courseFingerprint: fingerprint, stagesPlayed: 1 }),
        ...results.map((result) =>
          db.insert(courseScoreResult).values({ ...judged, ...result, courseScoreId: play.id, stagesPlayed: 1 }),
        ),
      ];
    return [
      db.insert(score).values({ ...common, chartFingerprint: fingerprint, playFingerprint: 'p' }),
      ...results.map(({ trophy: _trophy, trophyRank: _trophyRank, ...result }) =>
        db.insert(scoreResult).values({ ...judged, ...result, scoreId: play.id }),
      ),
    ];
  });
  await db.batch([db.delete(kind === 'chart' ? score : courseScore), ...statements]);
}

/** The stored best rows, by key. */
async function storedBests(kind: Kind): Promise<Map<string, Bests>> {
  if (kind === 'chart') {
    const rows = await db.select().from(bestScore);
    return new Map(
      rows.map(({ userId, chartFingerprint, ruleset, assisted, updatedAt: _updatedAt, ...row }) => [
        keyOf(userId, chartFingerprint, ruleset, assisted),
        { ...row, ...NO_TROPHY },
      ]),
    );
  }
  const rows = await db.select().from(courseBestScore);
  return new Map(
    rows.map(({ userId, courseFingerprint, ruleset, assisted, updatedAt: _updatedAt, ...row }) => [
      keyOf(userId, courseFingerprint, ruleset, assisted),
      row,
    ]),
  );
}

describe.each<Kind>(['chart', 'course'])('recomputeBests of a %s', (kind) => {
  beforeAll(async () => {
    await db
      .insert(user)
      .values(USERS.map((id) => ({ id, name: id, email: `${id}@example.invalid` })))
      .onConflictDoNothing();
    if (kind === 'chart')
      await db.insert(chart).values(
        FINGERPRINTS.map((chartFingerprint) => ({
          chartFingerprint,
          title: 'Chart',
          noteCount: 10,
          playFingerprints: [],
          documentKey: 'k',
          status: 'listed' as const,
        })),
      );
    else
      await db.insert(course).values(
        FINGERPRINTS.map((courseFingerprint) => ({
          courseFingerprint,
          name: 'Course',
          kind: 'grade' as const,
          constraints: [],
          stageChartFingerprints: [],
        })),
      );
  });

  test('keeps each best apart, with the play that reached it first', async () => {
    const play = (at: number, exScore: number, lamp: ClearLamp, missCount: number, trophyRank: number): Play => ({
      id: `play-${at}`,
      userId: USERS[0]!,
      fingerprint: FINGERPRINTS[0]!,
      assisted: false,
      playedRuleset: at === 2 ? 'lr2' : 'beatoraja',
      hidden: false,
      unranked: null,
      createdAt: new Date(at),
      results: [
        {
          ruleset: 'lr2',
          rulesetRevision: RULESET_REVISIONS.lr2,
          exScore,
          clearLamp: clearLampRank(lamp),
          missCount,
          outcome: null,
          trophy: TROPHIES[trophyRank]!,
          trophyRank,
        },
      ],
    });
    // LIGHT ASSIST EASY is stored as 10 and orders below EASY (3). The plays are stored in another order than accepted.
    await store(kind, [
      play(4, 10, 'EASY', 2, 2),
      play(3, 16, 'LIGHT_ASSIST_EASY', 2, 1),
      play(2, 16, 'EASY', 6, 2),
      play(1, 12, 'LIGHT_ASSIST_EASY', 4, 0),
    ]);
    await db.batch(recomputeBests(db, kind, { userIds: USERS }, 1));
    expect([...(await storedBests(kind)).values()]).toEqual([
      {
        bestEx: 16,
        bestExScoreId: 'play-2',
        bestExAt: new Date(2),
        bestLamp: clearLampRank('EASY'),
        bestLampScoreId: 'play-2',
        minMiss: 2,
        minMissScoreId: 'play-3',
        playCount: 4,
        playedHere: true,
        ...(kind === 'chart'
          ? NO_TROPHY
          : { bestTrophy: 'silvermedal', bestTrophyRank: 2, bestTrophyScoreId: 'play-2' }),
      },
    ]);
  });

  test('keeps the bests a fold of the plays keeps, ties and all', async () => {
    const plays = kind === 'chart' ? score : courseScore;
    for (let seed = 1; seed <= 60; seed += 1) {
      const random = randomFrom(seed);
      const list = Array.from({ length: 4 + random(24) }, (_, index) => randomPlay(random, index));
      await store(kind, list);
      await db.batch(recomputeBests(db, kind, { userIds: USERS }, 1));
      expect(await storedBests(kind), `seed ${seed}`).toEqual(foldBests(kind, list));

      // One play changes: recomputing the bests of its player on what it was played on is enough.
      const changed = list[random(list.length)]!;
      changed.hidden = !changed.hidden;
      await db.batch([
        db.update(plays).set({ hidden: changed.hidden }).where(eq(plays.id, changed.id)),
        ...recomputeBests(db, kind, { playId: changed.id }, 2),
      ]);
      expect(await storedBests(kind), `seed ${seed}, ${changed.id} changed`).toEqual(foldBests(kind, list));
    }
  });

  test('reads only the plays in its scope', async () => {
    for (const scope of [{ playId: 'play' }, { userIds: USERS }]) {
      for (const statement of recomputeBests(db, kind, scope, 1)) {
        const { sql: text, params } = (statement as unknown as { toSQL(): { sql: string; params: unknown[] } }).toSQL();
        const plan = await db.$client
          .prepare(`explain query plan ${text}`)
          .bind(...params)
          .all<{ detail: string }>();
        const scans = plan.results.map(({ detail }) => detail).filter((detail) => /^SCAN (?!\()/u.test(detail));
        expect(scans, plan.results.map(({ detail }) => detail).join('\n')).toEqual([]);
      }
    }
  });
});

test('the stored bests are of the current revision of every ruleset', () => {
  // A stored best does not say which revision its plays were judged by, so those of the revision before stay in the
  // rankings when a ruleset is raised. The change that raises one computes the bests again in a migration, as
  // docs/versioning.md section 3 describes, and then changes the revision here.
  expect(RULESET_REVISIONS).toEqual({
    lr2: 'lr2/0',
    beatoraja: 'beatoraja/0',
    dx: 'dx/0',
    plugout: 'plugout/0',
  });
});

describe('improvedBests', () => {
  const best = { bestEx: 10, bestExScoreId: 'a', bestLamp: 3, bestLampScoreId: 'a', minMiss: 5, minMissScoreId: 'a' };

  test('a first play improves every best', () => {
    expect(improvedBests('a', undefined, best)).toEqual({ exScore: true, lamp: true, missCount: true });
  });

  test('names the bests that moved to the play', () => {
    const after = { ...best, bestEx: 12, bestExScoreId: 'b', minMiss: 4, minMissScoreId: 'b' };
    expect(improvedBests('b', best, after)).toEqual({ exScore: true, lamp: false, missCount: true });
  });

  test('a play that equals a best improves nothing, even when it was accepted first', () => {
    expect(improvedBests('b', best, best)).toEqual({ exScore: false, lamp: false, missCount: false });
    const taken = { ...best, bestExScoreId: 'b', bestLampScoreId: 'b', minMissScoreId: 'b' };
    expect(improvedBests('b', best, taken)).toEqual({ exScore: false, lamp: false, missCount: false });
  });
});
