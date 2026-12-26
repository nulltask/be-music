import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { resolvePlayChart } from '../play-chart.ts';
import { basicChart, longNoteChart } from './charts.ts';
import { command, observePlay, tap } from './harness.ts';

/** AUTO taking the lanes of a manual play and handing them back (`play-takeover.ts`), without a seek. */
describe('AUTO takeover of a manual play', () => {
  for (const judgeRuleset of ['lr2', 'beatoraja', '____', 'plugout'] as const) {
    test(`${judgeRuleset}: AUTO plays the rest and keeps the score so far`, async () => {
      const play = await observePlay({
        driver: 'manual',
        chart: basicChart(),
        options: { judgeRuleset, endOnFailure: false },
        script: [...tap(500, '11'), ...tap(1000, '13'), command(1240, { kind: 'auto-play', enabled: true })],
      });
      // 11 @ 0.5 and 13 @ 1.0 by the player, 12 @ 0.75 missed, the eight notes from 1.25 on by AUTO.
      expect(play.summary!.perfect).toBe(10);
      expect(play.summary!.poor).toBe(1);
      expect(play.replay).toBeUndefined();
      expect(play.frames.generations ?? []).toHaveLength(0);
    });

    test(`${judgeRuleset}: the player gets the notes after AUTO hands the lanes back`, async () => {
      const play = await observePlay({
        driver: 'manual',
        chart: basicChart(),
        options: { judgeRuleset, endOnFailure: false },
        script: [
          command(0, { kind: 'auto-play', enabled: true }),
          command(1100, { kind: 'auto-play', enabled: false }),
          ...tap(1250, '16'),
        ],
      });
      // AUTO: 11, 12, 13. The player: the scratch @ 1.25; the seven notes after it pass.
      expect(play.summary!.perfect).toBe(4);
      expect(play.summary!.poor).toBe(7);
      expect(play.replay).toBeUndefined();
    });
  }

  test('changes hands as often as asked, and the combo goes on', async () => {
    const play = await observePlay({
      driver: 'manual',
      chart: basicChart(),
      options: { endOnFailure: false },
      script: [
        command(0, { kind: 'auto-play', enabled: true }),
        command(1100, { kind: 'auto-play', enabled: false }),
        ...tap(1250, '16'),
        command(1300, { kind: 'auto-play', enabled: true }),
        command(2200, { kind: 'auto-play', enabled: false }),
        ...tap(2500, '11'),
        command(2600, { kind: 'auto-play', enabled: true }),
      ],
    });
    expect(play.summary!.perfect).toBe(11);
    expect(play.summary!.poor).toBe(0);
    expect(play.summary!.maxCombo).toBe(11);
    // The chart's audio is never stopped or sought.
    expect(play.audio.filter((entry) => /seek|stop/.test(entry))).toEqual([]);
  });

  test('repeating the side that has the lanes changes nothing, and the replay is kept', async () => {
    const play = await observePlay({
      driver: 'manual',
      chart: basicChart(),
      options: { endOnFailure: false },
      script: [command(100, { kind: 'auto-play', enabled: false }), ...tap(500, '11')],
    });
    expect(play.summary!.perfect).toBe(1);
    expect(play.replay).toBeDefined();
  });

  for (const lnMode of [1, 2, 3] as const) {
    test(`LNMODE ${lnMode}: AUTO finishes a long note the player holds, and one of its own ends after the hand-back`, async () => {
      const held = await observePlay({
        driver: 'manual',
        chart: longNoteChart(lnMode),
        options: { judgeRuleset: 'beatoraja', endOnFailure: false },
        // 11 is held from 0.5; AUTO takes the lanes at 0.7, while it is down.
        script: [...tap(500, '11', 1500), command(700, { kind: 'auto-play', enabled: true })],
      });
      expect(held.summary!.poor).toBe(0);
      expect(held.summary!.bad).toBe(0);

      const handedBack = await observePlay({
        driver: 'manual',
        chart: longNoteChart(lnMode),
        options: { judgeRuleset: 'beatoraja', endOnFailure: false },
        // AUTO holds 11 (0.5 to 1.5) when the player gets the lanes at 0.7 and takes them again at 0.8.
        script: [
          command(0, { kind: 'auto-play', enabled: true }),
          command(700, { kind: 'auto-play', enabled: false }),
          command(800, { kind: 'auto-play', enabled: true }),
        ],
      });
      expect(handedBack.summary!.poor).toBe(0);
      expect(handedBack.summary!.bad).toBe(0);
      expect(handedBack.summary!.perfect).toBe(held.summary!.perfect);
    });
  }

  test('AUTO plays at once a note just past that the player has not hit', async () => {
    const play = await observePlay({
      driver: 'manual',
      chart: basicChart(),
      options: { endOnFailure: false },
      // 11 @ 0.5 is 50 ms past and still in reach when AUTO takes the lanes.
      script: [command(550, { kind: 'auto-play', enabled: true })],
    });
    expect(play.summary!.perfect).toBe(11);
    expect(play.audio.some((entry) => /key-a|#02|\b02\b/.test(entry))).toBe(true);
  });

  test('an AUTO play ignores the command', async () => {
    const plain = await observePlay({ driver: 'auto', chart: basicChart() });
    const asked = await observePlay({
      driver: 'auto',
      chart: basicChart(),
      script: [command(900, { kind: 'auto-play', enabled: false })],
    });
    expect(asked.summary).toEqual(plain.summary);
    expect(asked.judges).toEqual(plain.judges);
  });

  test('a seek before the first tick rebuilds as the AUTO play that starts the chart, in either order', async () => {
    const captureAt = [1.1];
    const auto = await observePlay({
      driver: 'auto',
      chart: basicChart(),
      script: [command(0, { kind: 'seek', seconds: 1.1 })],
      captureAt,
    });
    const enable = { kind: 'auto-play', enabled: true } as const;
    const seek = { kind: 'seek', seconds: 1.1 } as const;
    for (const commands of [
      [enable, seek],
      [seek, enable],
    ]) {
      const takeover = await observePlay({
        driver: 'manual',
        chart: basicChart(),
        script: [{ atMs: 0, commands }],
        captureAt,
      });
      // 11 @ 0.5, 12 @ 0.75 and 13 @ 1.0 count as AUTO's, as in an AUTO play sought there.
      expect(takeover.captured!['1.1']!.counts).toMatchObject({ perfect: 3, combo: 3, maxCombo: 3 });
      expect(takeover.captured).toEqual(auto.captured);
      expect(takeover.judges).toEqual(auto.judges);
      expect(takeover.summary!.exScore).toBe(auto.summary!.exScore);
    }
  });

  test('matches an AUTO play when AUTO has the lanes from the start', async () => {
    const auto = await observePlay({ driver: 'auto', chart: basicChart() });
    const takeover = await observePlay({
      driver: 'manual',
      chart: basicChart(),
      script: [command(0, { kind: 'auto-play', enabled: true })],
    });
    expect(takeover.judges).toEqual(auto.judges);
    expect(takeover.audio).toEqual(auto.audio);
    expect(takeover.summary!.exScore).toBe(auto.summary!.exScore);
  });
});

/**
 * A `#CONDITIONAL` block at 3 s whose branch the player's judgments pick: AUTO goes on with it. Each branch has a tap at
 * 3 s, a long note from 3.25 s to 3.5 s with an end sound and, at 4 s, a FREE ZONE of one beat with a scratch note on
 * its start: the `#WHEN` branch's on key 3 with the sound `02`, the `#DEFAULT` branch's on key 1 with `03`.
 */
describe('AUTO takeover on a chart with #CONDITIONAL', () => {
  const branch = (key: string, sound: string): string[] => [
    `#003${key}:${sound}${sound}ZZ00`,
    `#003${key}:0000${sound}00`,
    '#004SF:01',
    `#00416:${sound}`,
  ];
  const { chart, randomDraws, conditionalChart } = resolvePlayChart(
    parseChart(
      [
        '#BPM 240',
        '#RANK 3',
        '#TOTAL 300',
        '#CNOBJ ZZ',
        '#WAV01 a.wav',
        '#WAV02 when.wav',
        '#WAV03 default.wav',
        '#00111:01',
        '#CONDITIONAL 3',
        '#WHEN MISS>0',
        ...branch('13', '02'),
        '#DEFAULT',
        ...branch('11', '03'),
        '#ENDCONDITIONAL',
        '#00611:01',
      ].join('\n'),
      'bms',
    ),
    { conditionalBranches: true },
  );

  describe.each([
    ['#DEFAULT, for a player who hit the first note', tap(1000, '11'), '03'],
    ['the #WHEN branch, for a player who missed it', [], '02'],
  ] as const)('on %s', (_branch, script, sound) => {
    // The branch's sounds still to come before the block is taken, once it is, just past its tap and just past the note
    // in its FREE ZONE.
    test.each([
      [2200, 4],
      [2700, 4],
      [3050, 4],
      [4050, 1],
    ])('AUTO sounds only its notes from %d ms on', async (atMs, branchSounds) => {
      const play = await observePlay({
        driver: 'manual',
        chart,
        options: { judgeRuleset: 'lr2', endOnFailure: false, randomDraws, conditionalChart },
        script: [...script, command(atMs, { kind: 'auto-play', enabled: true })],
      });
      const sounds = play.audio.flatMap((entry) => {
        const [queuedMs, name, event] = entry.split(' ');
        return name!.startsWith('trigger') && Number(queuedMs) >= atMs ? [event!.slice(3, 5)] : [];
      });
      expect(sounds).toEqual([...Array.from({ length: branchSounds }, () => sound), '01']);
    });
  });
});
