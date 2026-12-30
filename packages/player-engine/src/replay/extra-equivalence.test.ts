import { countReplayNotes } from './rulesets.ts';
import { expect, test } from 'vite-plus/test';
import { parseChart } from '@be-music/chart-parser';
import { resolveChart } from '@be-music/chart-model';
import { preparePlaybackChart } from '../index.ts';
import { runRecordedPlay } from '../test-support/recorded-play.ts';
import { parseReplay, serializeReplay } from './format.ts';
import { simulateReplay } from './simulate.ts';

for (const extraNoteScratch of [false, true]) {
  test(`EXTRA records the effective population and simulates with scratch=${extraNoteScratch}`, async () => {
    const json = parseChart('#BPM 240\n#00101:01\n#00101:01\n#00201:02\n#00212:03', 'bms');
    const options = { extraNoteDepth: 2, extraNoteScratch };
    const preparedChart = preparePlaybackChart(resolveChart(json), options);
    const inputs = preparedChart.notes
      .flatMap((note) => [
        {
          action: 'down' as const,
          channels: [note.channel],
          source: 0,
          timeUs: Math.round(note.seconds * 1e6),
        },
        {
          action: 'up' as const,
          channels: [note.channel],
          source: 0,
          timeUs: Math.round(note.seconds * 1e6) + 20000,
        },
      ])
      .sort((a, b) => a.timeUs - b.timeUs);
    const played = await runRecordedPlay(json, inputs, 'beatoraja', { ...options, preparedChart });
    expect(played.summary.perfect).toBe(3);
    const replay = parseReplay(serializeReplay(played.replay));
    expect(replay.play.extraNotes).toEqual({ depth: 2, scratch: extraNoteScratch, changed: true });
    expect(countReplayNotes(replay.chart)).toBe(3);
    const simulated = simulateReplay(replay, { ruleset: 'beatoraja' });
    expect(simulated.judge).toMatchObject({ pgreat: 3, great: 0, good: 0, bad: 0, poor: 0 });
    expect(simulated.gauge.final).toBeCloseTo(played.summary.gauge!.current);
  });
}

test('EXTRA plays and records under every judge ruleset, including a host-prepared chart', async () => {
  const json = parseChart('#BPM 240\n#00101:01', 'bms');
  for (const ruleset of ['lr2', 'dx'] as const) {
    const preparedChart = preparePlaybackChart(resolveChart(json), { extraNoteDepth: 1 });
    const played = await runRecordedPlay(json, [], ruleset, { preparedChart });
    expect(played.replay.play).toMatchObject({ rules: { ruleset: ruleset }, extraNotes: { depth: 1, changed: true } });
  }
});

test('a battle that plays the scratch in the background records what the options added to it', async () => {
  const json = parseChart('#BPM 240\n#00016:01\n#00001:03\n#00101:03\n#00101:04', 'bms');
  const played = async (options: object) => {
    const { replay } = await runRecordedPlay(json, [], 'lr2', { battleMode: 'BATTLE-AS', ...options });
    expect(replay.chart.notes.filter(({ channel }) => channel === '16')).toEqual([]);
    return parseReplay(serializeReplay(replay)).chart.backgroundNotes;
  };
  const extra = { extraNoteDepth: 2, extraNoteScratch: true };
  expect(await played({ ...extra, longNoteModifier: 'ADD_LN', longNoteRate: 1 })).toEqual([
    { channel: '16', type: 'long', timeUs: 0, endTimeUs: 1_000_000, lnMode: 1, generatedLongNote: true },
  ]);
  expect(await played({ longNoteModifier: 'ADD_LN', longNoteRate: 0 })).toEqual([]);
  // Without an option that draws, the chart tells what is there.
  expect(await played(extra)).toBeUndefined();
  expect(await played({ ...extra, mineModifier: 'ADD_BLANK' })).toBeUndefined();
});

test('host-prepared EXTRA is recorded even when the host omits the duplicated engine selection', async () => {
  const json = parseChart('#BPM 240\n#00101:01', 'bms');
  const preparedChart = preparePlaybackChart(resolveChart(json), { extraNoteDepth: 1, extraNoteScratch: true });
  const played = await runRecordedPlay(json, [], 'beatoraja', { preparedChart });
  expect(played.replay.play).toMatchObject({ extraNotes: { depth: 1, scratch: true, changed: true } });
  await expect(runRecordedPlay(json, [], 'beatoraja', { preparedChart, extraNoteDepth: 0 })).rejects.toThrow(
    /shared prepared chart/,
  );
});
