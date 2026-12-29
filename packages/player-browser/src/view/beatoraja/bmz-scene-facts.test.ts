import { parseChart } from '@be-music/chart-parser';
import { DEFAULT_PLAY_OPTIONS, type LibraryChart, type PlayResult } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { readBMZDecideFacts, readBMZResultFacts } from './bmz-scene-facts.ts';

const json = parseChart('#BPM 120\n#LNMODE 2\n#LNTYPE 1\n#00118:01\n#00151:0101', 'bms');
const chart = { id: 'a', title: 'a', chartPath: 'a.bms', chart: json, bpm: 120, totalNotes: 2 } as LibraryChart;
const score = { total: 2, perfect: 1, great: 0, good: 0, bad: 1, poor: 0, exScore: 2, score: 2 };

describe('readBMZDecideFacts', () => {
  it("has the chart's own key mode beside the one it will be played in", () => {
    const playOptions = { ...DEFAULT_PLAY_OPTIONS, battleMode: 'BATTLE' as const };
    const facts = readBMZDecideFacts({ chart, playChart: json, playOptions, judgeRuleset: 'lr2' });
    expect(facts).toMatchObject({ sourceKeyMode: 7, keyMode: 14, longNoteProfile: 4, judgeRuleset: 'lr2' });
  });

  it('takes a play for the first only when the host tells there is no record', () => {
    const frame = { chart, playChart: json, playOptions: DEFAULT_PLAY_OPTIONS };
    const record = { lamp: 'EASY' };
    expect(readBMZDecideFacts(frame).firstPlay).toBe(false);
    expect(readBMZDecideFacts({ ...frame, chartFacts: {} as never }).firstPlay).toBe(true);
    expect(readBMZDecideFacts({ ...frame, chartFacts: { record } as never }).firstPlay).toBe(false);
  });
});

describe('readBMZResultFacts', () => {
  const result = { chart, score, playOptions: DEFAULT_PLAY_OPTIONS, judgeRuleset: 'beatoraja' } as PlayResult;

  it('reads the key mode and the long notes the replay recorded', () => {
    const replay = { chart: { laneMode: '9 KEY (PMS-STD)' }, play: { longNoteOverride: 'FORCE_CN' } };
    const facts = readBMZResultFacts({ ...result, replay } as unknown as PlayResult, { playChart: json });
    expect(facts).toMatchObject({ sourceKeyMode: 7, longNotes: { longNoteOverride: 'FORCE_CN' }, firstPlay: false });
    expect(facts.score).toBe(score);
  });

  it("gives a course's stages from their outcomes, the notes a stage never reached counted as misses", () => {
    const judge = { pgreat: 5, great: 1, good: 0, bad: 1, poor: 1, emptyPoor: 2 };
    const stageHistories = [
      { stageOutcome: { judge, exScore: 11, noteCount: 10 }, gaugeHistory: [{ value: 50 }], scoreHistory: [] },
      { gaugeHistory: [], scoreHistory: [{ exScore: 4 }] },
    ];
    const course = { ...result, courseRun: { stageHistories } } as unknown as PlayResult;
    expect(readBMZResultFacts(course, { playChart: undefined })).toMatchObject({
      firstPlay: true,
      courseStages: [{ exScore: 11, notes: 10, gauge: 50, missCount: 6 }, { exScore: 4 }],
    });
    // The stage's own count of the notes judged: one went by after its miss, without a POOR.
    const counted = {
      ...stageHistories[0],
      stageOutcome: { ...stageHistories[0]!.stageOutcome!, judgedNotes: 9 },
    };
    const countedCourse = { ...result, courseRun: { stageHistories: [counted] } } as unknown as PlayResult;
    expect(readBMZResultFacts(countedCourse, { playChart: undefined }).courseStages).toMatchObject([{ missCount: 5 }]);
  });
});
