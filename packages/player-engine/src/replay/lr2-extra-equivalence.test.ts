import { countReplayNotes } from './rulesets.ts';
import { expect, test } from 'vite-plus/test';
import { parseBMSBytes } from '@be-music/chart-parser';
import { resolveChart } from '@be-music/chart-model';
import { preparePlaybackChart, resolvePlayChart } from '../index.ts';
import { runRecordedPlay } from '../test-support/recorded-play.ts';
import { parseReplay, serializeReplay, type ReplayInputEvent } from './format.ts';
import { simulateReplay } from './simulate.ts';

const json = () =>
  parseBMSBytes(
    new TextEncoder().encode('#BPM 240\n#WAV01 ki-1.wav\n#WAV02 ki-2.wav\n#00111:01\n#00201:02\n#00311:01'),
  );

test('LR2 EXTRA records its source parameters, effective notes and deterministic simulation', async () => {
  const chart = json();
  const options = { lr2ExtraMode: true, lr2ExtraLevel: 0 } as const;
  const preparedChart = preparePlaybackChart(resolveChart(chart), { ...options, speed: 16 });
  const input = preparedChart.notes.flatMap((note) => [
    {
      timeUs: Math.round(note.seconds * 1e6),
      action: 'down' as const,
      channels: [note.channel],
      source: 0,
    },
    {
      timeUs: Math.round(note.seconds * 1e6) + 20000,
      action: 'up' as const,
      channels: [note.channel],
      source: 0,
    },
  ]);
  const played = await runRecordedPlay(chart, input, 'lr2', { ...options, preparedChart });
  const replay = parseReplay(serializeReplay(played.replay));
  expect(replay.play.lr2Extra).toEqual({ level: 0, tempo: 16 });
  expect(countReplayNotes(replay.chart)).toBe(3);
  expect(played.summary.perfect).toBe(3);
  expect(simulateReplay(replay, { ruleset: 'lr2' }).judge).toMatchObject({
    pgreat: 3,
    great: 0,
    good: 0,
    bad: 0,
    poor: 0,
  });
});

test('LR2 EXTRA remains selected outside a course but has no effective conversion inside one', () => {
  const chart = parseBMSBytes(new TextEncoder().encode('#BPM 120\n#LNOBJ ZZ\n#00111:01\n#00211:ZZ\n#00101:01'));
  const prepared = preparePlaybackChart(resolveChart(chart), {
    lr2ExtraMode: true,
    lr2ExtraLevel: 2,
    course: { kind: 'expert' },
  });
  expect(prepared).toMatchObject({
    modifiers: { lr2ExtraMode: true, lr2ExtraLevel: 2 },
    lr2ExtraMode: false,
    lr2ExtraConvertedObjectCount: 0,
  });
  expect(prepared.notes).toHaveLength(1);
  expect(prepared.notes[0]!.endSeconds).toBeDefined();
});

test('LR2 EXTRA plays under every judge ruleset, and the engine rejects mismatched host-prepared selections', async () => {
  const chart = json();
  const preparedChart = preparePlaybackChart(resolveChart(chart), { lr2ExtraMode: true, lr2ExtraLevel: 1 });
  const played = await runRecordedPlay(chart, [], 'beatoraja', { preparedChart });
  expect(played.replay.play).toMatchObject({ rules: { ruleset: 'beatoraja' }, lr2Extra: { level: 1 } });
  await expect(runRecordedPlay(chart, [], 'lr2', { preparedChart, lr2ExtraMode: false })).rejects.toThrow(
    /shared prepared chart/,
  );
  await expect(runRecordedPlay(chart, [], 'lr2', { preparedChart, lr2ExtraLevel: 2 })).rejects.toThrow(/lr2ExtraLevel/);
});

test.each(['lr2', 'beatoraja'] as const)(
  '%s: an early press keeps the note in its place out of EXTRA MODE',
  async (ruleset) => {
    // The `#DEFAULT` branch of the block at 3 s puts a long note over the plain one, which EXTRA MODE plays as a tap. The
    // block at 2 s makes the notes of both depend on more than their own tag.
    const lines = [
      '#BPM 240',
      '#WAV01 ki-1.wav',
      '#WAV02 ki-2.wav',
      '#WAV03 ki-3.wav',
      '#LNTYPE 1',
      '#00101:00000001',
      '#00311:03',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=0',
      '#00611:000200',
      '#ENDCONDITIONAL',
      '#CONDITIONAL 3',
      '#WHEN COMBO>=0',
      '#DEFAULT',
      '#00351:02',
      '#ENDCONDITIONAL',
    ];
    const source = parseBMSBytes(new TextEncoder().encode(lines.join('\n')));
    const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
    const press: ReplayInputEvent = { timeUs: 2_990_000, action: 'down', channels: ['11'], source: 0 };
    const { summary, replay } = await runRecordedPlay(chart, [press], ruleset, {
      conditionalChart,
      lr2ExtraMode: true,
    });

    expect(replay.chart.notes.filter(({ timeUs }) => timeUs === 3_000_000)).toHaveLength(1);
    // Nobody hits the note of the added sound and the one at 6 s.
    expect(summary).toMatchObject({ perfect: 1, poor: 2 });
    expect(simulateReplay(parseReplay(serializeReplay(replay)), { ruleset }).judge).toMatchObject({
      pgreat: 1,
      poor: 2,
    });
  },
);
