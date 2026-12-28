import { createEmptyJSON } from '@be-music/chart-source';
import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_NUM, BEATORAJA_OP } from '../runtime-ids.ts';
import {
  resolveBeatorajaDecideGraphValue,
  resolveBeatorajaDecideNumber,
  resolveBeatorajaDecideOps,
  type BeatorajaDecideInput,
} from './decide.ts';
import type { BeatorajaChartFacts } from './inputs.ts';

/** The facts every chart has. */
const CHART_FACTS: BeatorajaChartFacts = {
  playVariant: '7',
  traits: {},
  subartist: '',
  noteBreakdown: { normal: 0, ln: 0, scratch: 0, bss: 0 },
  density: { peak: { whole: 0, afterDot: 0 }, end: { whole: 0, afterDot: 0 }, average: { whole: 0, afterDot: 0 } },
  lengthSeconds: 0,
};

function decide(
  chart: { playLevel?: number | string; bpm?: number; difficulty?: number } = {},
  progress = 0,
): BeatorajaDecideInput {
  const json = createEmptyJSON('bms');
  if (chart.difficulty !== undefined) json.metadata.difficulty = chart.difficulty;
  return {
    chart: {
      ...(chart.playLevel !== undefined ? { playLevel: chart.playLevel } : {}),
      ...(chart.bpm !== undefined ? { bpm: chart.bpm } : {}),
      chart: json,
    },
    progress,
  };
}

describe('resolveBeatorajaDecideOps', () => {
  // Every screen's ops: no online ranking, a play that saves its score, no result flip.
  const SCREEN = [50, 61, 62, 350];

  it("lights the chart's difficulty ops and NOW_LOADING while the play loads", () => {
    expect(resolveBeatorajaDecideOps(decide({ difficulty: 4 }, 0.5))).toEqual([
      ...SCREEN,
      BEATORAJA_OP.LEVEL_ANOTHER,
      BEATORAJA_OP.DIFFICULTY_ANOTHER,
      BEATORAJA_OP.NOW_LOADING,
    ]);
  });

  it('lights the internet ranking when the host says whether one is read', () => {
    const ops = (online: boolean) => resolveBeatorajaDecideOps({ ...decide({}, 1), online });
    expect(ops(true)).toContain(BEATORAJA_OP.ONLINE);
    expect(ops(false)).toContain(BEATORAJA_OP.OFFLINE);
  });

  it('lights LOADED once the play has loaded, and DIFFICULTY_UNDEFINED for a chart without a difficulty', () => {
    expect(resolveBeatorajaDecideOps(decide({}, 1))).toEqual([
      ...SCREEN,
      BEATORAJA_OP.DIFFICULTY_UNDEFINED,
      BEATORAJA_OP.LOADED,
    ]);
    expect(resolveBeatorajaDecideOps(decide({}, 3))).toContain(BEATORAJA_OP.LOADED);
  });

  it("lights the player's CONSTANT setting", () => {
    const ops = (visualConstant: boolean) =>
      resolveBeatorajaDecideOps({ ...decide({}, 1), playConfig: { visualConstant } });
    expect(ops(true)).toContain(BEATORAJA_OP.CONSTANT);
    expect(ops(false)).not.toContain(BEATORAJA_OP.CONSTANT);
  });

  it('lights the stage of a course about to be played, the last one as the final stage', () => {
    const stages = [{ title: 'a' }, { title: 'b' }, { title: 'c' }];
    const ops = (stageIndex: number) =>
      resolveBeatorajaDecideOps({ ...decide({}, 1), course: { kind: 'grade', title: 'Dan', stages, stageIndex } });
    expect(ops(1)).toEqual(expect.arrayContaining([BEATORAJA_OP.MODE_COURSE, BEATORAJA_OP.COURSE_STAGE1 + 1]));
    expect(ops(2)).toEqual(expect.arrayContaining([BEATORAJA_OP.MODE_COURSE, BEATORAJA_OP.COURSE_STAGE_FINAL]));
    expect(resolveBeatorajaDecideOps(decide({}, 1))).not.toContain(BEATORAJA_OP.MODE_COURSE);
  });

  it("lights the chart's key mode, traits, difficulty and judge rank with its facts, and the BGA setting", () => {
    const facts: BeatorajaChartFacts = { ...CHART_FACTS, traits: { longNote: true }, difficulty: 3, judgeRank: 3 };
    expect(resolveBeatorajaDecideOps({ ...decide({ difficulty: 4 }, 1), facts, bga: true })).toEqual([
      ...SCREEN,
      BEATORAJA_OP.KEYSONG_7K,
      BEATORAJA_OP.HAS_LN,
      BEATORAJA_OP.LEVEL_HYPER,
      BEATORAJA_OP.DIFFICULTY_HYPER,
      BEATORAJA_OP.JUDGE_EASY,
      BEATORAJA_OP.BGA_ON,
      BEATORAJA_OP.LOADED,
    ]);
    expect(resolveBeatorajaDecideOps({ ...decide({}, 1), bga: false })).toContain(BEATORAJA_OP.BGA_OFF);
  });
});

describe('resolveBeatorajaDecideNumber', () => {
  it("reads the chart's #PLAYLEVEL as a whole number, 0 without a readable one", () => {
    expect(resolveBeatorajaDecideNumber(BEATORAJA_NUM.PLAYLEVEL, decide({ playLevel: 12.7 }))).toBe(12);
    expect(resolveBeatorajaDecideNumber(BEATORAJA_NUM.PLAYLEVEL, decide({ playLevel: '11+' }))).toBe(11);
    expect(resolveBeatorajaDecideNumber(BEATORAJA_NUM.PLAYLEVEL, decide({ playLevel: '?' }))).toBe(0);
    expect(resolveBeatorajaDecideNumber(BEATORAJA_NUM.PLAYLEVEL, decide())).toBe(0);
  });

  it('reads the listed BPM, its decimals dropped, on every BPM number without a main BPM', () => {
    const input = decide({ bpm: 149.6 });
    for (const id of [BEATORAJA_NUM.MAINBPM, BEATORAJA_NUM.MAXBPM, BEATORAJA_NUM.MINBPM]) {
      expect(resolveBeatorajaDecideNumber(id, input)).toBe(149);
    }
    // The BPM at the playhead is the play screen's alone.
    expect(resolveBeatorajaDecideNumber(BEATORAJA_NUM.NOWBPM, input)).toBeUndefined();
    expect(resolveBeatorajaDecideNumber(BEATORAJA_NUM.MAINBPM, decide())).toBeUndefined();
  });

  it("reads the chart's notes, #TOTAL, length and note kinds, and the player's own settings", () => {
    const input: BeatorajaDecideInput = {
      ...decide({ bpm: 150 }),
      facts: {
        ...CHART_FACTS,
        bpmRange: { min: 75, max: 300 },
        lengthSeconds: 125.5,
        total: 312.5,
        noteBreakdown: { normal: 600, ln: 100, scratch: 70, bss: 7 },
      },
      playConfig: { hiSpeed: 2.3, noteDurationMs: 501, judgeTimingMs: -12 },
      volumes: { system: 1, key: 0.5, background: 0.25 },
    };
    const read = (id: number): number | undefined =>
      resolveBeatorajaDecideNumber(id, { ...input, chart: { ...input.chart, totalNotes: 777 } });
    expect([74, 106, 90, 91, 1163, 1164, 350, 353].map(read)).toEqual([777, 777, 300, 75, 2, 5, 600, 7]);
    expect(read(BEATORAJA_NUM.BMS_TOTAL)).toBe(312);
    expect([310, 311, 10, 312, 313, 12, 57, 58, 59].map(read)).toEqual([2, 30, 230, 501, 300, -12, 100, 50, 25]);
  });

  it('reads the main BPM the play shows on 92, the listed BPM without one', () => {
    const input = { ...decide({ bpm: 149.6 }), mainBPM: 179.6 };
    expect(resolveBeatorajaDecideNumber(BEATORAJA_NUM.MAINBPM, input)).toBe(179);
    for (const id of [BEATORAJA_NUM.MAXBPM, BEATORAJA_NUM.MINBPM]) {
      expect(resolveBeatorajaDecideNumber(id, input)).toBe(149);
    }
    expect(resolveBeatorajaDecideNumber(BEATORAJA_NUM.MAINBPM, { ...input, mainBPM: 0 })).toBe(149);
  });

  it('reads the loading progress in whole percent, and hides the numbers of a play', () => {
    expect(resolveBeatorajaDecideNumber(BEATORAJA_NUM.LOADING_PROGRESS, decide({}, 0.426))).toBe(42);
    expect(resolveBeatorajaDecideNumber(BEATORAJA_NUM.LOADING_PROGRESS, decide({}, 2))).toBe(100);
    // Without a score beatoraja hides the EX score and the combo, and counts 0 judgments.
    expect(resolveBeatorajaDecideNumber(BEATORAJA_NUM.SCORE2, decide({}, 0.5))).toBeUndefined();
    expect(resolveBeatorajaDecideNumber(BEATORAJA_NUM.MAXCOMBO_LIVE, decide({}, 0.5))).toBeUndefined();
    expect(resolveBeatorajaDecideNumber(BEATORAJA_NUM.PERFECT, decide({}, 0.5))).toBe(0);
  });
});

describe('resolveBeatorajaDecideGraphValue', () => {
  it('fills the loading bar (102) with the progress and the volume bars, and draws no other bar graph', () => {
    expect(
      resolveBeatorajaDecideGraphValue(18, { ...decide(), volumes: { system: 1, key: 0.5, background: 0.25 } }),
    ).toBe(0.5);
    expect(resolveBeatorajaDecideGraphValue(102, decide({}, 0.25))).toBe(0.25);
    expect(resolveBeatorajaDecideGraphValue(102, decide({}, -1))).toBe(0);
    expect(resolveBeatorajaDecideGraphValue(1, decide({}, 0.25))).toBeUndefined();
  });
});
