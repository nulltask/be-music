import { describe, expect, it } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser/core';
import { writeOutBranches } from './characterization/conditional.ts';
import { command, observePlay, tap, type ScriptStep } from './characterization/harness.ts';
import type { PlayerUIFramePayload } from './ui-signal-bus.ts';
import { resolvePlayChart } from './play-chart.ts';

interface Shown {
  readonly driver?: 'manual' | 'auto';
  readonly script?: ScriptStep[];
  /** What of a frame is compared. */
  readonly read: (frame: PlayerUIFramePayload) => unknown;
}

/** Each change of what the frames of a play at BPM 240 show, where a measure lasts one second, until it is left at 9 s. */
async function readShown(lines: readonly string[], { driver = 'manual', script = [], read }: Shown) {
  const source = parseBMS(['#BPM 240', '#WAV01 a.wav', ...lines].join('\n'));
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const shown: Array<{ seconds: number; value: unknown }> = [];
  const { host } = await observePlay({
    driver,
    chart,
    script: [...script, command(9000, { kind: 'interrupt', reason: 'escape' })],
    options: { conditionalChart, judgeRuleset: 'lr2' },
    onFrame: (frame) => {
      const value = JSON.stringify(read(frame)) ?? 'nothing';
      if (value !== shown.at(-1)?.value) shown.push({ seconds: frame.currentSeconds, value });
    },
  });
  return { shown, highSpeeds: host.filter((entry) => entry.includes('high-speed')) };
}

/**
 * Plays `lines`, whose first branches are the ones taken, and the same chart with those branches written in place, and
 * expects the same on screen from `fromSeconds`, once the block has been decided.
 */
async function expectShownAsWritten(lines: readonly string[], shown: Shown, fromSeconds: number) {
  const pickFirst = lines.filter((line) => line.startsWith('#CONDITIONAL')).map(() => 0);
  const branch = await readShown(lines, shown);
  const written = await readShown(writeOutBranches(lines, pickFirst), shown);
  const later = ({ shown: changes }: typeof written) =>
    changes
      .filter(({ seconds }) => seconds > fromSeconds)
      .map(({ seconds, value }) => ({ seconds: Math.round(seconds * 1000) / 1000, value }));
  expect(later(branch)).toEqual(later(written));
  expect(branch.highSpeeds).toEqual(written.highSpeeds);
  return written;
}

const KEY_BOUND = [
  '#BMP01 a.bmp',
  '#BMP02 b.bmp',
  '#SWBGA01 100:400:11:0:255,255,255,255 0102',
  '#SWBGA02 100:400:11:0:255,255,255,255 02',
];

const REVERSAL = '#00408:01';
const KEEPS_ON = ['#CONDITIONAL 2', '#WHEN COMBO>=0', '#00212:01', '#DEFAULT', REVERSAL, '#ENDCONDITIONAL'];
const REVERSES = ['#CONDITIONAL 2', '#WHEN COMBO>=0', REVERSAL, '#DEFAULT', '#00212:01', '#ENDCONDITIONAL'];

// LR2 fires no event past a negative BPM, so what a play shows stops there; a branch can bring the reversal or drop it.
describe.each([
  ['drops the reversal of the default', KEEPS_ON, true],
  ['brings a reversal the default does not have', REVERSES, false],
])('a branch that %s', (_name, block, goesOn) => {
  it('shows the chart text as the chart written that way', async () => {
    const texts = ['#TEXT01 one', '#TEXT02 two', '#00199:01', '#00699:02', '#00711:01'];
    const read = (frame: PlayerUIFramePayload) => frame.chartText;
    const written = await expectShownAsWritten(['#BPM01 -240', ...texts, ...block], { read }, 2);
    expect(written.shown.some(({ value }) => String(value).includes('two'))).toBe(goesOn);
  });

  it('locks HIGH-SPEED as the chart written that way', async () => {
    const lines = [
      '#BPM01 -240',
      '#00111:01',
      '#00711:01',
      '#CHANGEOPTION01 774:HI-SPEED_x2.00',
      '#006A6:01',
      ...block,
    ];
    const script = [command(6500, { kind: 'high-speed', action: 'increase' })];
    const written = await expectShownAsWritten(lines, { script, read: (frame) => frame.chartOptions }, 2);
    expect(written.highSpeeds).toHaveLength(goesOn ? 0 : 1);
  });

  it('shows the key-bound BGA as the chart written that way', async () => {
    const lines = ['#BPM01 -240', ...KEY_BOUND, '#00111:01', '#00511:01', '#005A5:01', '#00711:01', ...block];
    const script = [...tap(1000, '11'), ...tap(5300, '11')];
    const written = await expectShownAsWritten(lines, { script, read: (frame) => frame.keyBoundBGA }, 2);
    expect(written.shown.length > 1).toBe(goesOn);
  });
});

describe('the key-bound BGA of a branch', () => {
  const read = (frame: PlayerUIFramePayload) => frame.keyBoundBGA;

  it('starts on the clock of the branch', async () => {
    // Measure 5 starts at 5 s, or at 8 s once measure 2 is played at BPM 60.
    const tempo = [
      '#CONDITIONAL 2',
      '#WHEN COMBO>=0',
      '#00208:01',
      '#00308:02',
      '#DEFAULT',
      '#00212:01',
      '#ENDCONDITIONAL',
    ];
    const lines = ['#BPM01 60', '#BPM02 240', ...KEY_BOUND, '#005A5:01', '#00911:01', ...tempo];
    const written = await expectShownAsWritten(lines, { script: [...tap(5300, '11'), ...tap(8200, '11')], read }, 2);
    expect(written.shown[1]!.seconds).toBeCloseTo(8.2, 1);
  });

  it('is shown when no other branch has any, for the notes AUTO plays in that branch', async () => {
    const block = [
      '#CONDITIONAL 2',
      '#WHEN COMBO>=0',
      '#003A5:01',
      '#00411:01',
      '#DEFAULT',
      '#00311:01',
      '#ENDCONDITIONAL',
    ];
    const { shown } = await readShown([...KEY_BOUND, '#00111:01', '#00511:01', ...block], { driver: 'auto', read });
    const started = shown.flatMap(({ value }) => /"startedSeconds":([\d.]+)/.exec(String(value))?.[1] ?? []);
    expect([...new Set(started)]).toEqual(['4', '5']);
  });
});
