import { gt, lt, sql } from 'drizzle-orm';
import type { BeMusicReplay } from '@be-music/player-engine/replay';
import { sha256HexAsync } from '@be-music/shared-utils/hash';
import type { score, courseScore } from '../db/schema.ts';

// Ignore short sequences where unrelated players can easily produce the same intervals.
const MIN_PRESSES = 8;

/** Preserve every interval within a stage, including releases, independently of device and recording origin. */
export async function inputSignature(fingerprint: string, stages: readonly BeMusicReplay[]) {
  let presses = 0;
  const sequences = stages.map(({ chart, inputs }) => {
    const start = inputs[0]?.timeUs ?? 0;
    return [
      chart.playFingerprint,
      inputs.map(({ action, channels, timeUs }) => {
        if (action === 'down') presses++;
        return [timeUs - start, action, channels];
      }),
    ];
  });
  if (presses < MIN_PRESSES) return null;
  return sha256HexAsync(JSON.stringify([fingerprint, sequences]));
}

/** Evaluate inside the INSERT so concurrent submissions cannot both miss each other. */
export async function replayObservation(
  table: typeof score | typeof courseScore,
  userId: string,
  fingerprint: string,
  stages: readonly BeMusicReplay[],
) {
  const signature = await inputSignature(fingerprint, stages);
  if (signature === null) return {};
  // Two index seeks skip all of this account's scores, even if it has submitted many matching plays.
  const match = (comparison: typeof lt) => sql`(
    select ${table.id} from ${table}
    where ${table.inputSignature} = ${signature} and ${comparison(table.userId, userId)}
    limit 1
  )`;
  return { inputSignature: signature, matchingScoreId: sql`coalesce(${match(lt)}, ${match(gt)})` };
}
