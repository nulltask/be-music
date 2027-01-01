import { resolveChart } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import type { PlayerUIFramePayload } from './ui-signal-bus.ts';
import { observePlay } from './characterization/harness.ts';
import { preparePlaybackChart } from './bootstrap.ts';
import { createConditionalPlayEnd, resolveConditionalObjectEnd } from './conditional-end.ts';
import { createConditionalPlay, type ConditionalPlay } from './conditional-play.ts';
import { resolvePlayChart } from './play-chart.ts';
import type { PlayerOptions } from './engine-types.ts';

const HEAD = ['#BPM 240', '#BPM01 60', '#BPM02 480', '#WAV01 a.wav', '#LNOBJ ZZ', '#TEXT01 late', '#00111:01'];

/** Plays `lines` under AUTO (a PRACTICE range by hand, with no key pressed) and gives the length its frames show and when it ended. */
async function playLength(lines: readonly string[], options: Partial<PlayerOptions> = {}) {
  const { chart, conditionalChart } = resolvePlayChart(parseBMS([...HEAD, ...lines].join('\n')), {
    conditionalBranches: true,
  });
  const totals: number[] = [];
  const played = await observePlay({
    driver: options.practice === undefined ? 'auto' : 'manual',
    chart,
    options: { ...(conditionalChart !== undefined ? { conditionalChart } : {}), ...options },
    onFrame: (frame: Readonly<PlayerUIFramePayload>) => totals.push(frame.totalSeconds),
  });
  expect(played.outcome).toBe('completed');
  return { first: totals[0], last: totals.at(-1), endedAtMs: played.endedAtMs, judged: played.summary?.perfect };
}

/** A block at measure 2 whose branch the play takes (`taken`) or leaves for the empty `#DEFAULT` one. */
const block = (taken: boolean, ...branch: string[]): string[] => [
  '#CONDITIONAL 2',
  taken ? '#WHEN COMBO>=0' : '#WHEN COMBO<0',
  ...branch,
  '#DEFAULT',
  '#ENDCONDITIONAL',
];

describe('a play is as long as the chart its branches make', () => {
  const tail = ['#00311:01'];
  const BRANCHES: [string, string[]][] = [
    ['a slower branch', ['#00208:01']],
    ['a faster branch', ['#00208:02']],
    ['a branch with a late note', ['#01511:01']],
    ['a branch with a late long note', ['#00512:01', '#00912:ZZ']],
    ['a branch with a late FREE ZONE', ['#009SG:01', '#010SG:01']],
    ['a branch with a late mine', ['#010D1:01']],
    ['a branch with a late invisible object', ['#01031:01']],
    ['a branch with a late sound', ['#01001:01']],
    ['a branch with a late text', ['#01099:01']],
    ['a branch that lengthens a measure', ['#00202:4']],
  ];
  test.each(BRANCHES)('%s', async (_, branch) => {
    // One at a time: the plays share the harness's virtual clock.
    const without = await playLength(tail);
    const with_ = await playLength([...branch, ...tail]);
    const left = await playLength([...block(false, ...branch), ...tail]);
    const taken = await playLength([...block(true, ...branch), ...tail]);
    expect(without.endedAtMs).not.toBe(with_.endedAtMs);
    expect(left).toEqual({ ...without, first: left.first });
    expect(taken).toEqual({ ...with_, first: taken.first });
    // Until the block picks, the play is as long as its default branch makes it.
    expect(left.first).toBe(without.first);
    expect(taken.first).toBe(without.first);
  });

  // Without an `END TIME` a PRACTICE range runs to the chart's end.
  test.each(BRANCHES.flatMap(([name, branch]) => [1, 3].map((bars) => [name, bars, branch] as const)))(
    '%s, in a PRACTICE without an END TIME and %i rest bars',
    async (_, restBarsAfter, branch) => {
      const options = {
        judgeRuleset: 'beatoraja',
        practice: { startMs: 0, gauge: 'NORMAL', startGauge: 20, restBarsAfter },
      } as const;
      const without = await playLength(tail, options);
      const with_ = await playLength([...branch, ...tail], options);
      const left = await playLength([...block(false, ...branch), ...tail], options);
      const taken = await playLength([...block(true, ...branch), ...tail], options);
      expect(with_.endedAtMs).toBeGreaterThan(0);
      expect(left.last).toBeCloseTo(without.last!, 6);
      expect(left.endedAtMs).toBeCloseTo(without.endedAtMs!, 3);
      expect(taken.last).toBeCloseTo(with_.last!, 6);
      expect(taken.endedAtMs).toBeCloseTo(with_.endedAtMs!, 3);
    },
  );
});

test('a FREE ZONE of the branches not taken does not hold the play open', async () => {
  // Two blocks have an end of it each, so the play settles which notes are left after each choice.
  const inDefault = (measure: number, line: string) => [
    `#CONDITIONAL ${measure}`,
    '#WHEN COMBO>=0',
    '#DEFAULT',
    line,
    '#ENDCONDITIONAL',
  ];
  const without = await playLength(['#00411:01']);
  const left = await playLength([...inDefault(2, '#009SG:01'), ...inDefault(3, '#010SG:01'), '#00411:01']);
  expect(left).toEqual({ ...without, first: left.first });
  expect(left.first).toBeGreaterThan(without.first!);
});

test('a block past the last note keeps the play going until it picks', async () => {
  const at = ['#CONDITIONAL 6', '#WHEN AUTO==1', '#00811:01', '#DEFAULT', '#ENDCONDITIONAL'];
  const taken = await playLength(at);
  expect(taken).toMatchObject({ first: 6, last: 8, judged: 2 });
  const left = await playLength([at[0]!, '#WHEN AUTO==0', ...at.slice(2)]);
  const short = await playLength([]);
  expect(left).toMatchObject({ first: 6, last: short.last, judged: 1 });
  expect(left.endedAtMs).toBeGreaterThanOrEqual(6000);
  expect(left.endedAtMs!).toBeLessThan(taken.endedAtMs!);
});

test('a PRACTICE range keeps its own end', async () => {
  const practice = { startMs: 0, endMs: 2500, gauge: 'NORMAL', startGauge: 20 } as const;
  const lines = ['#00411:01', '#00811:01'];
  const plain = await playLength(lines, { judgeRuleset: 'beatoraja', practice });
  const left = await playLength([...block(false, '#01511:01'), ...lines], { judgeRuleset: 'beatoraja', practice });
  expect(left.last).toBeCloseTo(plain.last!, 6);
  expect(left.endedAtMs).toBeCloseTo(plain.endedAtMs!, 3);
});

describe('resolveConditionalObjectEnd', () => {
  const blocks: ConditionalPlay['blocks'] = [
    { seconds: 2, branches: [{ when: 'COMBO>0' }, { default: true }], defaultBranch: 1 },
    {
      seconds: 4,
      branches: [{ when: 'COMBO>0' }, { default: true }],
      defaultBranch: 2,
      parent: { block: 0, branch: 0 },
    },
  ];
  const end = (
    selections: (number | undefined)[],
    tag: { block: number; branch: number },
    start: number,
    to?: number,
  ) => resolveConditionalObjectEnd({ blocks, run: { selections } }, tag, start, to);

  test('counts an untagged object and one of the branch in play whole', () => {
    expect(resolveConditionalObjectEnd({ blocks, run: { selections: [] } }, undefined, 5, 7)).toBe(7);
    expect(end([undefined, undefined], { block: 0, branch: 1 }, 5, 7)).toBe(7);
    expect(end([0, undefined], { block: 0, branch: 0 }, 5, 7)).toBe(7);
    expect(end([0, 0], { block: 1, branch: 0 }, 5, 7)).toBe(7);
  });

  test('waits for the block that can still bring an object in, the outermost first', () => {
    expect(end([undefined, undefined], { block: 0, branch: 0 }, 5, 7)).toBe(2);
    expect(end([undefined, undefined], { block: 1, branch: 0 }, 5, 7)).toBe(2);
    expect(end([0, undefined], { block: 1, branch: 0 }, 5, 7)).toBe(4);
  });

  test('leaves out what no choice brings in any more', () => {
    expect(end([1, undefined], { block: 0, branch: 0 }, 5, 7)).toBe(0);
    expect(end([1, 2], { block: 1, branch: 0 }, 5, 7)).toBe(0);
    expect(end([0, undefined], { block: 0, branch: 1 }, 5, 7)).toBe(0);
    // What comes before the block stays the default branch's.
    expect(end([undefined, undefined], { block: 0, branch: 0 }, 1)).toBe(0);
    expect(end([0, undefined], { block: 0, branch: 1 }, 1)).toBe(1);
  });
});

test('the end is worked out once for each choice', () => {
  const resolved = {
    beatResolver: { measureToBeat: (m: number) => m * 4 },
    timing: { beatToSeconds: (b: number) => b },
  };
  const conditional = createConditionalPlay(
    [{ measure: 1, branches: [{ when: 'COMBO>=0' }, { default: true }] }],
    resolved as unknown as Parameters<typeof createConditionalPlay>[1],
    { auto: true },
  )!;
  let reads = 0;
  const note = (seconds: number, branch: number) => ({
    get seconds() {
      reads += 1;
      return seconds;
    },
    event: { prepared: { conditional: { block: 0, branch } } },
  });
  const notes = [note(9, 0), note(5, 1)] as unknown as Parameters<typeof createConditionalPlayEnd>[1]['notes'];
  let changes = 0;
  const read = createConditionalPlayEnd(conditional, {
    notes,
    scorableNotes: [],
    objects: [],
    changeTags: [],
    changesEnd: () => changes,
  });
  expect(read()).toBe(5);
  const once = reads;
  expect(read()).toBe(5);
  expect(reads).toBe(once);
  conditional.run.selections[0] = 0;
  expect(read()).toBe(9);
  changes = 12;
  expect(read()).toBe(12);
});

test('in a two-player play the notes, mines and invisible objects end with the branches of their own player', () => {
  const resolved = {
    beatResolver: { measureToBeat: (m: number) => m * 4 },
    timing: { beatToSeconds: (b: number) => b },
  };
  const create = () =>
    createConditionalPlay(
      [{ measure: 1, branches: [{ when: 'COMBO>=0' }, { default: true }] }],
      resolved as unknown as Parameters<typeof createConditionalPlay>[1],
      { auto: true },
    )!;
  const [first, second] = [create(), create()];
  const object = (channel: string, seconds: number, branch: number) => ({
    channel,
    seconds,
    event: { prepared: { conditional: { block: 0, branch } } },
  });
  type Content = Parameters<typeof createConditionalPlayEnd>[1];
  const read = (content: { notes?: object[]; objects?: object[][]; sounds?: object[] }) =>
    createConditionalPlayEnd(
      first,
      {
        notes: [],
        scorableNotes: [],
        objects: [],
        changeTags: [],
        changesEnd: () => 0,
        ...content,
      } as unknown as Content,
      second,
    )();
  first.run.selections[0] = 1;
  second.run.selections[0] = 0;
  for (const place of [(item: object) => ({ notes: [item] }), (item: object) => ({ objects: [[item]] })]) {
    expect(read(place(object('11', 9, 0)))).toBe(0);
    expect(read(place(object('21', 9, 0)))).toBe(9);
    expect(read(place(object('11', 9, 1)))).toBe(9);
    expect(read(place(object('21', 9, 1)))).toBe(0);
  }
  // The background sounds are the 1P player's.
  expect(read({ sounds: [object('01', 9, 0)] })).toBe(0);
  expect(read({ sounds: [object('01', 9, 1)] })).toBe(9);
});

test.each([
  ['text', '#01099:01'],
  ['an option change', '#010A6:01'],
  ['a mine', '#010D1:01'],
])('a block past the last note that brings in only %s plays on to it', async (_, line) => {
  const lines = ['#CHANGEOPTION01 774:HI-SPEED_x0.25'];
  const plain = await playLength([...lines, line]);
  const taken = await playLength([...lines, '#CONDITIONAL 6', '#WHEN COMBO>=0', line, '#DEFAULT', '#ENDCONDITIONAL']);
  expect(plain.last).toBeGreaterThanOrEqual(10);
  expect(taken).toEqual({ ...plain, first: 6 });
});

describe('a block past the last note that brings in only a sound', () => {
  /** Plays on a chart the host prepared; a host that waits for its sounds gives the end of the last one in play. */
  const play = async (condition: string, waitsForSounds: boolean) => {
    const lines = ['#CONDITIONAL 6', '#WHEN ' + condition, '#00801:01', '#DEFAULT', '#ENDCONDITIONAL'];
    const { chart, conditionalChart } = resolvePlayChart(parseBMS([...HEAD, ...lines].join('\n')), {
      conditionalBranches: true,
    });
    const preparedChart = preparePlaybackChart(resolveChart(chart), { conditionalChart }, 0, () => 0.5);
    let soundsEnd = 2;
    preparedChart.onConditionalTimeline = (_active, branches) => {
      soundsEnd = branches[0] === 0 ? 9 : 2;
    };
    const ui = {
      tuiEnabled: true,
      start: () => undefined,
      stop: () => undefined,
      dispose: () => undefined,
      triggerPoor: () => undefined,
      clearPoor: () => undefined,
      get playbackEndSeconds() {
        return waitsForSounds ? soundsEnd : undefined;
      },
    };
    const { endedAtMs, audio, replay } = await observePlay({
      driver: 'auto',
      chart,
      options: { conditionalChart, preparedChart, createUIRuntime: async () => ui },
    });
    const branches = replay?.chart.conditionalBlocks?.map((block) => block.branch);
    return { endedAtMs, branches, sounded: audio.some((line) => line.includes('01:01@8')) };
  };

  test('is waited for by a host that waits for its sounds', async () => {
    const taken = await play('COMBO>=0', true);
    expect(taken).toMatchObject({ branches: [0], sounded: true });
    expect(taken.endedAtMs).toBeGreaterThanOrEqual(9000);
    const left = await play('COMBO<0', true);
    expect(left).toMatchObject({ branches: [1], sounded: false });
    expect(left.endedAtMs).toBeGreaterThanOrEqual(6000);
    expect(left.endedAtMs).toBeLessThan(taken.endedAtMs);
  });

  test('is not by a host that ends the play with its chart', async () => {
    const { endedAtMs, branches } = await play('COMBO>=0', false);
    expect(endedAtMs).toBeLessThan(6000);
    expect(branches).toEqual([undefined]);
  });
});
