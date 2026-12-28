import { resolveConstantVisibility } from '@be-music/player-scene-model';
import { expect, test } from 'vite-plus/test';
import { resolveConstantCutBeat } from './constant-cut.ts';

test('cuts long notes at the beat the chart reaches in the note duration, whatever the fade', () => {
  const beatAtSeconds = (seconds: number): number => seconds * 2;
  for (const fadeMs of [-200, 0, 100]) {
    const constant = resolveConstantVisibility({ enabled: true, durationMs: 500, fadeMs });
    expect(resolveConstantCutBeat(constant, 3, beatAtSeconds)).toBe(7);
  }
  expect(resolveConstantCutBeat(resolveConstantVisibility({ durationMs: 500 }), 3, beatAtSeconds)).toBe(Infinity);
  expect(resolveConstantCutBeat(resolveConstantVisibility({ enabled: true }), 3, undefined)).toBe(Infinity);
  expect(resolveConstantCutBeat(undefined, 3, beatAtSeconds)).toBe(Infinity);
});
