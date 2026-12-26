import { clearLampRank, type ClearLamp } from '@be-music/player-engine/ruleset';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { openDatabase, type Database } from '../db/client.ts';
import { bestScore, user } from '../db/schema.ts';
import { mergeBestScores, type BestScores, type PlayFigures } from '../scoring/best.ts';
import { startTestBindings } from '../test-support/support.ts';
import { mergedBestColumns, toBestScoreRow, toBestScores } from './bests.ts';

const chartFingerprint = 'bmfp0:merged-bests';
let db: Database;
let dispose: () => Promise<void>;
beforeAll(async () => {
  const bindings = await startTestBindings();
  dispose = bindings.dispose;
  db = openDatabase(bindings.env.DB);
  await db.$client
    .prepare(
      `insert into chart (chart_fingerprint, title, note_count, play_fingerprints, document_key, status, created_at, updated_at)
       values (?, 'Chart', 10, '[]', 'k', 'listed', 0, 0)`,
    )
    .bind(chartFingerprint)
    .run();
});
afterAll(() => dispose());

const play = (at: number, exScore: number, lamp: ClearLamp, missCount: number): PlayFigures => ({
  scoreId: `play-${at}`,
  playedAt: at,
  exScore,
  lamp: clearLampRank(lamp),
  missCount,
});

/** What the upserts of `plays` leave when they are stored in this order. */
async function stored(userId: string, plays: readonly PlayFigures[]) {
  await db.insert(user).values({ id: userId, name: 'Player', email: `${userId}@example.invalid` });
  for (const each of plays) {
    const key = { userId, chartFingerprint, ruleset: 'lr2' as const, assisted: false };
    await db
      .insert(bestScore)
      .values(toBestScoreRow(key, mergeBestScores(undefined, each).next, each.playedAt === 2, each.playedAt))
      .onConflictDoUpdate({
        target: [bestScore.userId, bestScore.chartFingerprint, bestScore.ruleset, bestScore.assisted],
        set: mergedBestColumns(bestScore, each.lamp),
      });
  }
  return (await db.select().from(bestScore).where(eq(bestScore.userId, userId)))[0]!;
}

describe('mergedBestColumns', () => {
  // LIGHT ASSIST EASY is stored as 10 and orders below EASY (3).
  const plays = [
    play(1, 12, 'LIGHT_ASSIST_EASY', 4),
    play(2, 16, 'EASY', 6),
    play(3, 16, 'LIGHT_ASSIST_EASY', 2),
    play(4, 10, 'FULL_COMBO', 2),
  ];
  const fold = (list: readonly PlayFigures[]) =>
    list.reduce<BestScores | undefined>((bests, each) => mergeBestScores(bests, each).next, undefined);

  test('keeps the bests mergeBestScores keeps', async () => {
    const row = await stored('in-order', plays);
    expect(toBestScores(row)).toEqual(fold(plays));
    expect(toBestScores(row)).toMatchObject({ bestExScoreId: 'play-2', bestLampScoreId: 'play-4', playCount: 4 });
    expect(row).toMatchObject({ playedHere: true, updatedAt: new Date(4) });
  });

  test('keeps the same bests when the plays are stored out of order', async () => {
    const orders = [
      [3, 2, 1, 0],
      [2, 0, 3, 1],
      [3, 0, 1, 2],
    ];
    const { minMissScoreId: _, ...expected } = fold(plays)!;
    for (const [index, order] of orders.entries()) {
      const row = await stored(
        `out-of-order-${index}`,
        order.map((at) => plays[at]!),
      );
      expect(toBestScores(row)).toMatchObject(expected);
      expect(row).toMatchObject({ playedHere: true, updatedAt: new Date(4) });
    }
  });
});
