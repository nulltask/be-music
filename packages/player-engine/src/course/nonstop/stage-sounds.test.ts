import { planBMDSynthesis, resolveChart, type BMDSynthesisPlan } from '@be-music/chart-model';
import { parseBMS, parseChart } from '@be-music/chart-parser';
import type { BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import type { NonstopConnection } from '../definition.ts';
import { stitchNonstopCourse } from './compose.ts';

const GATED = 'P0 N60 V100 G48';
const ONE_SHOT = 'D N38 V127';

/** A `.bmd` chart whose `01` lasts a quarter note: at 120 BPM in measure 1, at 240 BPM in measure 2. */
const bmd = (...lines: string[]): BeMusicJSON =>
  parseBMS(
    [
      '#BPM 120',
      '#BPM01 240',
      `#WAV01 ${GATED}`,
      `#WAV02 ${ONE_SHOT}`,
      '#WAV03 kick.wav',
      '#00111:01010002',
      '#00101:0003',
      '#00208:01',
      '#00211:01',
      ...lines,
    ].join('\n'),
    { bmd: true },
  );
const bms = (...lines: string[]): BeMusicJSON => parseChart(lines.join('\n'), 'bms');

function stitch(charts: BeMusicJSON[], options: { connections?: NonstopConnection[]; stitch?: number } = {}) {
  const result = stitchNonstopCourse(
    charts.map((chart) => ({ chart })),
    { connections: ['blank2'], assetPath: (stage, _kind, path) => `s${stage}/${path}`, ...options },
  );
  if (!result.ok) throw new Error(result.reason);
  return result;
}

/** What each synthesized object of a chart sounds like, in play order. */
function soundsOf(chart: BeMusicJSON): Array<{ definition: string; gateMs?: number; seconds: number; voice: string }> {
  const resolved = resolveChart(chart);
  const plan: BMDSynthesisPlan | undefined = planBMDSynthesis(resolved);
  return resolved.sampleTriggers.flatMap((trigger) => {
    const render = plan?.renderByEvent.get(trigger.event);
    if (render === undefined) return [];
    return [
      {
        definition: trigger.samplePath!,
        ...(render.gateMs === undefined ? {} : { gateMs: render.gateMs }),
        seconds: Math.round(trigger.seconds * 1000) / 1000,
        voice: plan!.voiceByEvent.get(trigger.event)!,
      },
    ];
  });
}

describe('the synthesizer sounds of a BMD stage', () => {
  const plain = bms('#BPM 150', '#WAV01 other.wav', '#00111:01', '#00211:01');
  const bmson = parseChart(
    JSON.stringify({
      version: '1.0.0',
      info: { title: '', artist: '', genre: '', init_bpm: 120, judge_rank: 100, total: 100, level: 1, resolution: 240 },
      sound_channels: [{ name: 'n.wav', notes: [{ x: 1, y: 960, l: 0, c: false }] }],
    }),
    'bmson',
  );

  test.each([
    ['BMS', plain],
    ['bmson', bmson],
  ] as const)('sound as they do alone (%s output)', (_format, other) => {
    const alone = soundsOf(bmd());
    expect(alone.map(({ gateMs }) => gateMs)).toEqual([500, 500, undefined, 250]);
    const { chart, map } = stitch([bmd(), other]);
    const sounds = soundsOf(chart);
    expect(sounds.map(({ voice: _voice, ...sound }) => sound)).toEqual(
      alone.map(({ voice: _voice, ...sound }) => sound),
    );
    // The objects that share a voice in the stage share one in the course.
    expect(sounds.map(({ voice }) => voice)).toEqual(alone.map(({ voice }) => `0:${voice}`));
    // Every slot belongs to its stage, for its fades and its rate; the file is still found through the host.
    expect(map.stages[0]!.wavKeys).toHaveLength(4);
    expect(Object.values(chart.resources.wav)).toContain('s0/kick.wav');
    expect(Object.values(chart.resources.wav)).toContain(GATED);
  });

  test('keep the font and the rate of their own stage', () => {
    const { chart } = stitch([plain, bmd('#SOUNDFONT own.sf2'), bmd()], { connections: ['cut-fit', 'blank2'] });
    const renders = planBMDSynthesis(resolveChart(chart))!.renders.filter(
      (render) => render.gateMs !== undefined || render.definition.gate !== undefined,
    );
    // Stage 2 follows a stage of 150 BPM with FIT: it plays 1.25 times as fast, its sounds rendered at its own tempo.
    expect(renders.map(({ soundFont, rate, gateMs }) => [soundFont, rate, gateMs])).toEqual([
      ['s1/own.sf2', 1.25, 500],
      ['s1/own.sf2', 1.25, 250],
      [undefined, undefined, 500],
      [undefined, undefined, 250],
    ]);
  });

  test('two slots of one gate length are one slot of the course', () => {
    const { chart } = stitch([bmd(), plain]);
    const slots = Object.values(chart.resources.wavSynthesis ?? {});
    expect(slots.filter((slot) => slot.definition === GATED).map((slot) => slot.gateMs)).toEqual([500, 250]);
  });

  test('stay files that are not found for a replay of an earlier rule version', () => {
    const { chart } = stitch([bmd(), plain], { stitch: 6 });
    expect(chart.resources.wavSynthesis).toBeUndefined();
    expect(Object.values(chart.resources.wav)).toContain(`s0/${GATED}`);
  });
});

describe('the mines of a BMD stage', () => {
  // `1z` is 123 in base 62, and 71 read in base 36.
  const mines = (chart: BeMusicJSON): (number | undefined)[] => resolveChart(chart).mines.map((mine) => mine.damage);
  const stage = bmd('#001D2:1z');

  test('deal the damage they deal alone', () => {
    expect(mines(stage)).toEqual([123]);
    expect(mines(stitch([stage, bms('#BPM 120', '#WAV01 a.wav', '#00111:01', '#001D2:1Z')]).chart)).toEqual([123, 71]);
  });

  test('keep the value as written for a replay of an earlier rule version', () => {
    expect(mines(stitch([stage, stage], { stitch: 6 }).chart)).toEqual([71, 71]);
  });
});
