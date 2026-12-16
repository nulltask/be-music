import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { runRecordedPlay } from '../test-support/recorded-play.ts';
import { parseReplay, serializeReplay, type ReplayInputEvent } from './format.ts';
import { simulateReplay } from './simulate.ts';

/** One long note on lane 11 from 1 s to 3 s (BPM 240), ended by `endHeader`'s object, and a tap on 12 at 4 s. */
function chart(endHeader: 'lnObjs' | 'cnObjs' | 'hcnObjs' | 'hlnObjs'): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 240;
  json.metadata.rank = 2;
  json.metadata.total = 4;
  if (endHeader === 'lnObjs') json.bms.lnObjs = ['ZZ'];
  else json.bms[endHeader] = ['ZZ'];
  json.events = [
    { measure: 1, channel: '11', position: [0, 1], value: '01' },
    { measure: 3, channel: '11', position: [0, 1], value: 'ZZ' },
    { measure: 4, channel: '12', position: [0, 1], value: '01' },
  ];
  return json;
}

function input(seq: number, timeUs: number, action: 'down' | 'up', channel: string): ReplayInputEvent {
  return { seq, timeUs, action, channels: [channel], source: 0 };
}

const HELD = [input(0, 1_000_000, 'down', '11'), input(1, 3_000_000, 'up', '11'), input(2, 4_000_000, 'down', '12')];
const LET_GO = [input(0, 1_000_000, 'down', '11'), input(1, 1_500_000, 'up', '11'), input(2, 4_000_000, 'down', '12')];

async function play(endHeader: Parameters<typeof chart>[0], inputs: ReplayInputEvent[], ruleset: 'beatoraja' | 'lr2') {
  const run = await runRecordedPlay(chart(endHeader), inputs, ruleset, { gauge: 'GROOVE' });
  const replay = parseReplay(serializeReplay(run.replay));
  const simulated = simulateReplay(replay, { ruleset });
  expect(simulated.judge).toEqual(replay.results!.native!.judge);
  expect(simulated.gauge).toEqual(replay.results!.native!.gauge);
  return { replay, judge: simulated.judge, gauge: simulated.gauge.final };
}

describe('HLN (#HLNOBJ, long-note mode 4)', () => {
  test('the replay records the mode and reads it back', async () => {
    const { replay } = await play('hlnObjs', HELD, 'beatoraja');
    expect(replay.chart.notes.find((note) => note.type === 'long')?.lnMode).toBe(4);
  });

  test('beatoraja rules: one judgment like an LN, and the gauge gains while it is held like an HCN', async () => {
    const ln = await play('lnObjs', HELD, 'beatoraja');
    const hcn = await play('hcnObjs', HELD, 'beatoraja');
    const hln = await play('hlnObjs', HELD, 'beatoraja');
    expect(hln.judge).toEqual(ln.judge);
    expect(hcn.judge).not.toEqual(ln.judge);
    expect(hln.gauge).toBeGreaterThan(ln.gauge);
  });

  test('beatoraja rules: let go early, it keeps its head judgment and the gauge drains until the end passes', async () => {
    const ln = await play('lnObjs', LET_GO, 'beatoraja');
    const hln = await play('hlnObjs', LET_GO, 'beatoraja');
    const held = await play('hlnObjs', HELD, 'beatoraja');
    expect(hln.judge).toEqual(held.judge);
    expect(hln.judge).not.toEqual(ln.judge);
    expect(hln.gauge).toBeLessThan(held.gauge);
  });

  test('LR2 rules: let go early, it is the BAD an LN gets', async () => {
    const ln = await play('lnObjs', LET_GO, 'lr2');
    const hln = await play('hlnObjs', LET_GO, 'lr2');
    expect(hln.judge).toEqual(ln.judge);
    expect(hln.gauge).toBe(ln.gauge);
  });

  test('LR2 rules play it as the LN every long note is there', async () => {
    const ln = await play('lnObjs', HELD, 'lr2');
    const hln = await play('hlnObjs', HELD, 'lr2');
    expect(hln.judge).toEqual(ln.judge);
    expect(hln.gauge).toBe(ln.gauge);
  });

  test('#CNOBJ ends a CN and #HCNOBJ an HCN whatever #LNMODE says', async () => {
    const cn = await play('cnObjs', HELD, 'beatoraja');
    const hcn = await play('hcnObjs', HELD, 'beatoraja');
    expect(cn.replay.chart.notes.find((note) => note.type === 'long')?.lnMode).toBe(2);
    expect(hcn.replay.chart.notes.find((note) => note.type === 'long')?.lnMode).toBe(3);
    expect(hcn.judge).toEqual(cn.judge);
    expect(hcn.gauge).toBeGreaterThan(cn.gauge);
  });
});
