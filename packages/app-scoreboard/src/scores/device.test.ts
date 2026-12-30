import { test, expect } from 'vite-plus/test';
import { replayDevice } from './device.ts';
import { makeReplay, makeChart } from '../test-support/support.ts';
import { insightsFixture } from '../test-support/insights.ts';
import { loadPlayRanking } from '../ranking-plays.ts';

test('classifies sources actually used without storing their names', () => {
  const replay = makeReplay(makeChart(['#00111:01']), { noteCount: 1, hits: 1 });
  replay.play.inputSources.push({ id: 2, kind: 'button', device: 'controller', label: 'a' });
  expect(replayDevice(replay)).toBe('keyboard');
  replay.inputs[0]!.source = 2;
  expect(replayDevice(replay)).toBe('mixed');
  expect(replayDevice({ ...replay, inputs: [] })).toBe('unknown');
});
test('device rankings choose plays from that class alone', async () => {
  const { db, request, dispose, list, fingerprint } = await insightsFixture();
  try {
    await list();
    const filter = {
      chartFingerprint: fingerprint,
      assisted: false,
      ruleset: 'lr2',
      includeAnonymous: true,
      playedHereOnly: false,
      viewerId: undefined,
    } as const;
    const rank = (device: 'keyboard' | 'touch') =>
      loadPlayRanking(db, filter, { device, everyPlay: false }, { offset: 0, limit: 10 });
    expect((await rank('keyboard')).players).toBe(1);
    expect((await rank('touch')).players).toBe(0);
    expect(await (await request('/charts/' + fingerprint + '?device=touch')).text()).toContain('device=keyboard');
  } finally {
    await dispose();
  }
});
