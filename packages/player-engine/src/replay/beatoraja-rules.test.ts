import { parseBMS } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { observePlay, tap, type ScriptStep } from '../core/characterization/harness.ts';
import { parseReplay, serializeReplay, type BeMusicReplay } from './format.ts';
import { simulateReplay } from './simulate.ts';

describe('an LN let go early', () => {
  // At BPM 240: a long note on 11 from 1 s to 2 s, one on 12 at 1.8125 s, and a last note on 11 at 3 s.
  const longNote = parseBMS(
    [
      '#BPM 240',
      '#RANK 2',
      '#TOTAL 200',
      '#WAV01 a.wav',
      '#00151:01',
      '#00251:01',
      `#00112:${'00'.repeat(13)}010000`,
      '#00311:01',
    ].join('\n'),
  );
  const play = async (script: ScriptStep[], laneModeExtension = '.bms') => {
    const { replay } = await observePlay({
      driver: 'manual',
      chart: longNote,
      options: { judgeRuleset: 'beatoraja', gauge: 'GROOVE', laneModeExtension },
      script: [{ atMs: 1000, down: ['11'] }, ...script],
    });
    const recorded = parseReplay(serializeReplay(replay!));
    expect(recorded.play.rules.versions.beatoraja).toBe('0.9.0');
    // The play and its replay agree.
    const simulated = simulateReplay(recorded, { ruleset: 'beatoraja' });
    const native = recorded.results!.native!;
    expect(simulated.judge).toEqual(native.judge);
    expect(simulated).toMatchObject({ fast: native.fast, slow: native.slow, maxCombo: native.maxCombo });
    return { judge: native.judge, fast: native.fast, maxCombo: native.maxCombo };
  };

  // 150 ms before the tail: a GOOD against beatoraja's long-note-end windows.
  const letGo: ScriptStep = { atMs: 1850, up: ['11'] };
  const pressedAgain: ScriptStep[] = [letGo, { atMs: 1900, down: ['11'] }, { atMs: 2050, up: ['11'] }];

  test('is judged by the release', async () => {
    const { judge, fast } = await play([letGo]);
    expect(judge).toMatchObject({ pgreat: 0, good: 1, bad: 0 });
    expect(fast).toBe(1);
  });

  test('keeps the judgment of its head when it is pressed again before the tail', async () => {
    expect((await play(pressedAgain)).judge).toMatchObject({ pgreat: 1, good: 0 });
  });

  test('is judged when its tail passes, after what was judged in between', async () => {
    // A BAD on 12 between the release and the tail breaks the combo the long note would have started.
    const released: ScriptStep = { atMs: 1880, up: ['11'] };
    const script = [released, ...tap(1905, '12', 40), ...tap(3000, '11')];
    const current = await play(script);
    expect(current.judge).toMatchObject({ pgreat: 1, good: 1, bad: 1 });
    expect(current.maxCombo).toBe(2);
  });

  test('is a BAD at the tail when its margin has not run out by then', async () => {
    // Nine keys give a BAD release 0.2 s; the tail comes first.
    const script: ScriptStep[] = [{ atMs: 1820, up: ['11'] }];
    expect((await play(script, '.pms')).judge).toMatchObject({ pgreat: 0, bad: 1 });
  });

  test('settles at once when the replay has another note inside it or at its tail', async () => {
    // At BPM 240, a long note on 11 from 1 s to 2 s. Its tap at 3 s is moved to the tail, or 62.5 ms before it: a replay
    // can hold such a note where the chart leaves it out.
    const spaced = parseBMS(
      ['#BPM 240', '#RANK 2', '#TOTAL 200', '#WAV01 a.wav', '#00151:01', '#00251:01', '#00311:01'].join('\n'),
    );
    for (const tapMs of [2000, 1937.5]) {
      // The release 100 ms before the tail is a GREAT, and the press after it a PGREAT on the tap.
      const { replay } = await observePlay({
        driver: 'manual',
        chart: spaced,
        options: { judgeRuleset: 'beatoraja', gauge: 'GROOVE' },
        script: [
          { atMs: 1000, down: ['11'] },
          { atMs: 1900, up: ['11'] },
          { atMs: tapMs, down: ['11'] },
          { atMs: tapMs + 50, up: ['11'] },
        ],
      });
      const recorded = parseReplay(serializeReplay(replay!));
      expect(recorded.play.rules.versions.beatoraja).toBe('0.9.0');
      const taps = recorded.chart.notes.filter((note) => note.type !== 'long');
      expect(taps).toHaveLength(1);
      const overlapping: BeMusicReplay = {
        ...recorded,
        chart: {
          ...recorded.chart,
          notes: recorded.chart.notes.map((note) => (note === taps[0] ? { ...note, timeUs: tapMs * 1000 } : note)),
        },
      };
      expect(simulateReplay(overlapping, { ruleset: 'beatoraja' }).judge).toMatchObject({
        pgreat: 1,
        great: 1,
        good: 0,
        bad: 0,
        poor: 0,
        emptyPoor: 0,
      });
      // Without the tap in the way, that press takes the long note back.
      expect(simulateReplay(recorded, { ruleset: 'beatoraja' }).judge).toMatchObject({ great: 0 });
    }
  });
});
