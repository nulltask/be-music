import { createEmptyJSON, type BMSExtensions } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { stitchNonstopCourse } from './compose.ts';
import { carryFirstStageFields, STITCHED_BMS_FIELDS, type StitchedFields } from './stitched-fields.ts';

function stage(name: string) {
  const chart = createEmptyJSON('bms');
  chart.metadata = {
    ...chart.metadata,
    bpm: 120,
    title: name,
    comment: name,
    stageFile: `${name}-stage.png`,
    titleImage: `${name}-title.png`,
    playLevel: 7,
    rank: { value: 1, unit: 'index' },
    preview: `${name}.ogg`,
  };
  Object.assign(chart.bms, {
    loadingFile: `${name}-loading.png`,
    readyFile: ' ',
    baseBPM: 90,
    resultFile: `${name}.wav`,
  } satisfies Partial<BMSExtensions>);
  chart.resources.wav = { '01': 'a.wav' };
  chart.events = [{ measure: 1, channel: '11', position: [0, 1], value: '01' }];
  return chart;
}

describe('what a stitched chart declares', () => {
  test('opens with the first stage’s images and level, and leaves out what only a chart alone has', () => {
    const result = stitchNonstopCourse([{ chart: stage('a') }, { chart: stage('b') }], {
      connections: ['cut'],
      title: 'Course',
      assetPath: (index, _kind, path) => `s${index}/${path}`,
    });
    if (!result.ok) throw new Error(result.reason);
    const { metadata, bms } = result.chart;
    expect(metadata).toEqual({
      title: 'Course',
      bpm: 150,
      stageFile: 's0/a-stage.png',
      titleImage: 's0/a-title.png',
      playLevel: 7,
      rank: { value: 1, unit: 'index' },
      extras: {},
    });
    expect(bms).toMatchObject({ loadingFile: 's0/a-loading.png' });
    // A blank name is no image.
    expect(bms.readyFile).toBeUndefined();
    const declared = Object.entries(bms).filter(([key, value]) => {
      const rule = STITCHED_BMS_FIELDS[key as keyof BMSExtensions];
      const empty = value === undefined || (typeof value === 'object' && Object.keys(value).length === 0);
      return !empty && (rule === 'left out' || rule === 'per stage');
    });
    expect(declared).toEqual([]);
  });
});

describe('carryFirstStageFields', () => {
  test('needs a decision for every field, and only takes images from text', () => {
    interface Chart {
      level: number;
      image?: string;
      note?: string;
    }
    const target: Chart = { level: 0 };
    const rules: StitchedFields<Chart> = { level: 'first', image: 'first image', note: 'left out' };
    carryFirstStageFields(target, { level: 3, image: ' a.png ', note: 'x' }, rules, (path) => `s0/${path}`);
    expect(target).toEqual({ level: 3, image: 's0/a.png' });
    // @ts-expect-error a field without a decision
    const missing: StitchedFields<Chart> = { level: 'first', image: 'first image' };
    // @ts-expect-error a number is no image
    const wrong: StitchedFields<Chart> = { level: 'first image', image: 'first', note: 'first' };
    expect([missing, wrong]).toHaveLength(2);
  });
});
