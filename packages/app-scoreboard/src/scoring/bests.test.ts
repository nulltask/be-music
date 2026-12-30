import { eq } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { CLEAR_LAMPS, clearLampRank } from '@be-music/player-engine/ruleset';
import { mergeCourseTrophy, type CourseTrophyBest } from '../courses/figures.ts';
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
import { mergeBestScores, type BestScores } from './best.ts';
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

/** The best rows of `plays`, by key: the plays that count, folded in the order they were accepted. */
function foldBests(kind: 'chart' | 'course', plays: readonly Play[]) {
  const rows = new Map<string, { bests: BestScores; trophy: CourseTrophyBest; playedHere: boolean }>();
  const accepted = [...plays].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
  for (const play of accepted) {
    if (play.hidden || play.unranked !== null) continue;
    for (const result of play.results) {
      if (result.outcome !== null) continue;
      const key = [play.userId, play.fingerprint, result.ruleset, play.assisted].join(' ');
      const current = rows.get(key);
      rows.set(key, {
        bests: mergeBestScores(current?.bests, {
          scoreId: play.id,
          playedAt: play.createdAt.getTime(),
          exScore: result.exScore,
          lamp: result.clearLamp,
          missCount: result.missCount,
        }).next,
        trophy: mergeCourseTrophy(current?.trophy, {
          scoreId: play.id,
          trophy: result.trophy,
          rank: result.trophyRank,
        }).next,
        playedHere: (current?.playedHere ?? false) || play.playedRuleset === result.ruleset,
      });
    }
  }
  // A chart's row has no trophy.
  return new Map([...rows].map(([key, { trophy, ...row }]) => [key, kind === 'chart' ? row : { ...row, trophy }]));
}

/** Replaces every stored play with `plays`. */
async function store(kind: 'chart' | 'course', plays: readonly Play[]): Promise<void> {
  const stored = { gauge: 'GROOVE', assistFlags: [], verification: 'L4', serverEngine: 'e', replayKey: 'r' };
  const judged = { rulesetRevision: '1', noteCount: 10, maxCombo: 0, gaugeType: 'GROOVE', gaugeFinal: 0, judges: {} };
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
      ...results.map(({ trophy: _, trophyRank: _rank, ...result }) =>
        db.insert(scoreResult).values({ ...judged, ...result, scoreId: play.id }),
      ),
    ];
  });
  await db.batch([db.delete(kind === 'chart' ? score : courseScore), ...statements]);
}

/** The stored best rows as `foldBests` gives them. */
async function storedBests(kind: 'chart' | 'course') {
  const rows =
    kind === 'chart'
      ? (await db.select().from(bestScore)).map((row) => ({ ...row, fingerprint: row.chartFingerprint, trophy: null }))
      : (await db.select().from(courseBestScore)).map((row) => ({
          ...row,
          fingerprint: row.courseFingerprint,
          trophy: { trophy: row.bestTrophy, rank: row.bestTrophyRank, scoreId: row.bestTrophyScoreId },
        }));
  return new Map(
    rows.map((row) => [
      [row.userId, row.fingerprint, row.ruleset, row.assisted].join(' '),
      {
        bests: {
          bestEx: row.bestEx,
          bestExScoreId: row.bestExScoreId,
          bestExAt: row.bestExAt.getTime(),
          bestLamp: row.bestLamp,
          bestLampScoreId: row.bestLampScoreId,
          minMiss: row.minMiss,
          minMissScoreId: row.minMissScoreId,
          playCount: row.playCount,
        },
        ...(row.trophy === null ? {} : { trophy: row.trophy }),
        playedHere: row.playedHere,
      },
    ]),
  );
}

describe.each(['chart', 'course'] as const)('recomputeBests of a %s', (kind) => {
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
