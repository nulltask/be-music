import { describe, expect, test } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser/core';
import { resolvePlayChart } from '../play-chart.ts';
import { basicChart, longNoteChart } from './charts.ts';
import { command, observePlay, tap } from './harness.ts';

describe('manual practice seek', () => {
  for (const judgeRuleset of ['lr2', 'beatoraja', 'dx', 'plugout'] as const) {
    test(`${judgeRuleset}: resets score and skips earlier notes without recording a replay`, async () => {
      const play = await observePlay({
        driver: 'manual',
        chart: basicChart(),
        options: { judgeRuleset, endOnFailure: false },
        script: [...tap(500, '11'), command(600, { kind: 'seek', seconds: 3 }), ...tap(600, '12')],
      });
      expect(play.summary!.perfect).toBe(1);
      expect(play.summary!.poor).toBe(1);
      expect(play.summary!.exScore).toBe(2);
      expect(play.replay).toBeUndefined();
    });
    test(`${judgeRuleset}: seeking back creates fresh input and judge state`, async () => {
      const play = await observePlay({
        driver: 'manual',
        chart: basicChart(),
        options: { judgeRuleset, endOnFailure: false },
        script: [...tap(500, '11'), command(700, { kind: 'seek', seconds: 0 }), ...tap(1200, '11')],
      });
      expect(play.summary!.perfect).toBe(1);
      expect(play.summary!.exScore).toBe(2);
      expect(play.replay).toBeUndefined();
    });
  }
  test('skips the tail of a long note held before the seek', async () => {
    const play = await observePlay({
      driver: 'manual',
      chart: longNoteChart(3),
      options: { judgeRuleset: 'beatoraja', endOnFailure: false },
      script: [...tap(500, '11', 1500), command(700, { kind: 'seek', seconds: 1.2 })],
    });
    expect(play.summary!.perfect).toBe(0);
    expect(play.replay).toBeUndefined();
  });
});

test('manual practice seeks preserve pause and reset the gauge after earlier misses', async () => {
  const play = await observePlay({
    driver: 'manual',
    chart: basicChart(),
    options: { endOnFailure: false },
    script: [
      command(2000, { kind: 'toggle-pause' }),
      command(2100, { kind: 'seek', seconds: 3 }),
      command(2300, { kind: 'seek', seconds: 0 }),
      command(2500, { kind: 'toggle-pause' }),
    ],
  });
  expect(play.frames.generations?.[0]).toMatch(/seconds=3 .*paused/);
  expect(play.frames.generations?.[1]).toMatch(/seconds=0 .*paused/);
  expect(play.ui.filter((entry) => entry.includes('seek'))).toHaveLength(2);
});

describe('a manual practice seek over a #CONDITIONAL block', () => {
  // At BPM 240 a measure lasts one second. The branch taken at 3 s plays on at 120 or 480 BPM, with a note of its own.
  const NOTES = ['#00111:01', '#00213:01', '#00413:01', '#00513:01', '#00613:01'];
  const branch = ['#00308:01', '#00312:0001'];
  const missesOf = async (tempo: string, lines: string[], seconds: number, atMs?: number) => {
    const source = parseBMS(['#BPM 240', '#BPM01 ' + tempo, '#WAV01 a.wav', ...NOTES, ...lines].join('\n'));
    const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
    const play = await observePlay({
      driver: 'manual',
      chart,
      options: {
        ...(conditionalChart !== undefined ? { conditionalChart } : {}),
        judgeRuleset: 'lr2',
        endOnFailure: false,
        ...(atMs === undefined ? { startAtSeconds: seconds } : {}),
      },
      script: atMs === undefined ? [] : [command(atMs, { kind: 'seek', seconds })],
    });
    return play.judges;
  };

  test.each([
    ['120', 'forward', 4.5, 500],
    ['120', 'from the start', 4.5, undefined],
    ['480', 'forward', 3.4, 500],
    ['480', 'from the start', 3.4, undefined],
    ['480', 'back', 2.5, 3800],
  ] as const)('judges the notes left on the clock of the branch taken: %s BPM, %s', async (tempo, _, seconds, atMs) => {
    const block = ['#CONDITIONAL 3', '#WHEN COMBO>=0', ...branch, '#DEFAULT', '#00311:0001', '#ENDCONDITIONAL'];
    const judges = await missesOf(tempo, block, seconds, atMs);
    expect(judges).toEqual(await missesOf(tempo, branch, seconds, atMs));
    expect(judges.length).toBeGreaterThan(1);
  });
});

describe('a judged FREE ZONE and AUTO SCRATCH, played from partway', () => {
  // 120 BPM, a bar every 2 s: the zone runs from 2.0 to 4.0 over scratch notes at 2.0, 2.5 and 3.0.
  const zoneChart = () =>
    parseBMS('#BPM 120\n#WAV01 a.wav\n#WAV02 key.wav\n#001SF:01\n#002SF:01\n#00116:02020200\n#00311:02');
  const scratchSounds = async (from: number, way: 'started' | 'sought') => {
    const play = await observePlay({
      driver: 'manual',
      chart: zoneChart(),
      options: {
        judgeRuleset: 'lr2',
        autoScratch: true,
        endOnFailure: false,
        ...(way === 'started' ? { startAtSeconds: from } : {}),
      },
      script: [
        ...(way === 'sought' ? [command(100, { kind: 'seek', seconds: from })] : []),
        command(2000, { kind: 'interrupt', reason: 'escape' }),
      ],
    });
    return play.audio.filter((entry) => / trigger(-at)? 16:/.test(entry)).map((entry) => entry.replace(/^\S+ /, ''));
  };
  for (const way of ['started', 'sought'] as const) {
    test(`${way} behind the zone, its notes stay silent`, async () => {
      expect(await scratchSounds(5, way)).toEqual([]);
    });
    test(`${way} inside the zone, only the notes from there on sound`, async () => {
      expect(await scratchSounds(2.75, way)).toEqual(['trigger 16:02@1+2/4']);
    });
  }
});
