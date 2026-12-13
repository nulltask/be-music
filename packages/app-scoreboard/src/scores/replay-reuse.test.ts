import { expect, test } from 'vite-plus/test';
import { makeChart, makeReplay } from '../test-support/support.ts';
import { inputSignature } from './replay-reuse.ts';

const chart = makeChart(['#00111:01010101', '#00211:01010101']);
const play = (hits = 8) => makeReplay(chart, { noteCount: 8, hits });

test('skips short plays and counts presses across the run', async () => {
  expect(await inputSignature('a', [])).toBeNull();
  expect(await inputSignature('a', [play(7)])).toBeNull();
  expect(await inputSignature('a', [play(4), play(4)])).toMatch(/^[0-9a-f]{64}$/);
});

test('ignores constant offsets and device identifiers, but retains every event and its relative time', async () => {
  const signature = await inputSignature('a', [play()]);
  const shifted = play();
  for (const input of shifted.inputs) {
    input.timeUs -= 1234;
    input.source++;
  }
  expect(await inputSignature('a', [shifted])).toBe(signature);
  shifted.inputs[1]!.timeUs++;
  expect(await inputSignature('a', [shifted])).not.toBe(signature);
  const changed = play();
  changed.inputs[1]!.channels = ['12'];
  expect(await inputSignature('a', [changed])).not.toBe(signature);
  changed.inputs[1]!.channels = ['11'];
  changed.inputs[1]!.action = 'down';
  expect(await inputSignature('a', [changed])).not.toBe(signature);
});

test('separates charts, branch outcomes and stage order', async () => {
  const branch = play();
  branch.chart.playFingerprint = 'different';
  const signature = await inputSignature('a', [play(), branch]);
  expect(await inputSignature('b', [play(), branch])).not.toBe(signature);
  expect(await inputSignature('a', [play(), play()])).not.toBe(signature);
  expect(await inputSignature('a', [branch, play()])).not.toBe(signature);
});
