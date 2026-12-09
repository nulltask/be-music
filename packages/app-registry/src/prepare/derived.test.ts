import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { startTestBindings } from '../test-support/support.ts';
import { DERIVED_WRITE_BATCH, derivedPointerWriter, loadDerivedPointers } from './derived.ts';

let DB: D1Database;
let dispose: () => Promise<void>;
beforeAll(async () => {
  const started = await startTestBindings();
  DB = started.env.DB;
  dispose = started.dispose;
}, 30_000);
afterAll(() => dispose());

const sha = (n: number) => n.toString(16).padStart(64, '0');
const opus = { recipeId: 'web-opus-test', toolchain: 'ffmpeg-test' };

describe('derived pointers', () => {
  test('reads back the results and the kept sources one recipe recorded, past the bound values of one query', async () => {
    const writer = derivedPointerWriter(DB, () => 1);
    const sources = Array.from({ length: 2 * DERIVED_WRITE_BATCH + 7 }, (_, index) => sha(index + 1));
    for (const [index, source] of sources.entries()) {
      writer.add(opus, source, index % 3 === 0 ? { kept: 'not-smaller' } : { sha256: sha(1000 + index), size: index });
    }
    writer.add({ recipeId: 'web-png-test', toolchain: 'ffmpeg-test' }, sha(1), { kept: 'not-convertible' });
    await writer.flush();

    const pointers = await loadDerivedPointers(DB, opus.recipeId, [...sources, sha(9999)]);
    expect(pointers.size).toBe(sources.length);
    expect(pointers.get(sha(1))).toEqual({ kept: 'not-smaller' });
    expect(pointers.get(sha(2))).toEqual({ sha256: sha(1001), size: 1 });
    expect(pointers.has(sha(9999))).toBe(false);
    expect(await loadDerivedPointers(DB, 'web-png-test', [sha(1)])).toEqual(
      new Map([[sha(1), { kept: 'not-convertible' }]]),
    );
  });

  test('replaces what a source had for a recipe', async () => {
    const writer = derivedPointerWriter(DB, () => 2);
    writer.add(opus, sha(5000), { kept: 'conversion-failed' });
    writer.add(opus, sha(5000), { sha256: sha(5001), size: 3 });
    await writer.flush();
    expect(await loadDerivedPointers(DB, opus.recipeId, [sha(5000)])).toEqual(
      new Map([[sha(5000), { sha256: sha(5001), size: 3 }]]),
    );
  });

  test('reads nothing for no sources', async () => {
    expect((await loadDerivedPointers(DB, opus.recipeId, [])).size).toBe(0);
  });
});
