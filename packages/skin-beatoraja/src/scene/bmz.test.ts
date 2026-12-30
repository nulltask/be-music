import { DEFAULT_PLAY_OPTIONS } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { BMZ_NUM, BMZ_OP } from '../bmz-ids.ts';
import {
  BMZ_LONG_NOTE_KIND,
  bmzHiSpeedOfOptions,
  bmzHiSpeedOfPlay,
  bmzKeyMode,
  planBMZKeyMode,
  planBMZSessionMode,
  resolveBMZIndex,
  resolveBMZNumber,
  resolveBMZOps,
  resolveBMZText,
} from './bmz.ts';
import { BEATORAJA_HIDDEN_INDEX } from './option-index.ts';

describe('the key mode', () => {
  it('is the key count of a play variant', () => {
    expect(['5', '7', '9', '14', '48', 'generic-6'].map(bmzKeyMode)).toEqual([5, 7, 9, 14, 48, 6]);
    expect([undefined, 'generic-13'].map(bmzKeyMode)).toEqual([undefined, undefined]);
  });

  it('is planned from the options that turn a chart into another', () => {
    expect(planBMZKeyMode('7')).toBe(7);
    expect(planBMZKeyMode('7', 'BATTLE')).toBe(14);
    expect(planBMZKeyMode('5', 'BATTLE')).toBe(10);
    expect(planBMZKeyMode('7', 'OFF', 1)).toBe(9);
    expect(planBMZKeyMode('5', 'OFF', 1)).toBe(5);
  });

  it('counts the lanes with the scratch, and lights its ops', () => {
    expect(resolveBMZNumber(BMZ_NUM.KEYMODE_LANES, { keyMode: 7 })).toBe(8);
    expect(resolveBMZNumber(BMZ_NUM.KEYMODE_LANES, { keyMode: 9 })).toBe(9);
    expect(resolveBMZOps({ keyMode: 7 })).toEqual([1973, 1908, 1914]);
    expect(resolveBMZOps({ keyMode: 14 })).toEqual([1973, 1912, 1915]);
    expect(resolveBMZOps({ keyMode: 9 })).toEqual([1973, 1910, 1913]);
    expect(resolveBMZOps({ keyMode: 48, sourceKeyMode: 24 })).toEqual([1973, 20501, 1915, 20502]);
  });
});

describe('the hi-speed', () => {
  it('is read from the options, CLASSIC HI-SPEED overriding a level', () => {
    const options = { ...DEFAULT_PLAY_OPTIONS, normalHiSpeedLevel: 7, floatingHiSpeed: false, classicHiSpeed: false };
    expect(bmzHiSpeedOfOptions(options)).toEqual({ floating: false, normal: true, normalLevel: 7 });
    expect(bmzHiSpeedOfOptions({ ...options, classicHiSpeed: true })).toEqual({ floating: false, normal: false });
  });

  it("shows a floating hi-speed's target, and the green number of the moment for another", () => {
    const floating = { hiSpeed: 4, bpm: 120, visibleFraction: 1 };
    const target = { floating, multiplier: 1 } as unknown as Parameters<typeof bmzHiSpeedOfPlay>[0];
    expect(bmzHiSpeedOfPlay(target, 280)).toEqual({ floating: true, normal: false, greenNumber: 300 });
    expect(bmzHiSpeedOfPlay({ multiplier: 1 }, 280)).toEqual({ floating: false, normal: false, greenNumber: 280 });
  });

  it('is named by its mode, its base and its setting', () => {
    const facts = { hiSpeed: { floating: true, normal: true, normalLevel: 7 } };
    const ids = [BMZ_NUM.HISPEED_MODE, BMZ_NUM.BASE_HISPEED, BMZ_NUM.HISPEED_SETTING];
    expect(ids.map((id) => resolveBMZNumber(id, facts))).toEqual([1, 1, 3]);
    expect(ids.map((id) => resolveBMZText(id, facts))).toEqual(['FHS', 'NHS', 'NORMAL+FLOATING']);
    expect(resolveBMZOps(facts)).toContain(BMZ_OP.FLOATING_HISPEED);
  });
});

describe('the session mode', () => {
  it('tells PRACTICE, AUTO PLAY and AUTO PLAY of two players from a play of the player', () => {
    const modes = [{}, { battle: true }, { practice: true }, { autoPlay: true }, { autoPlay: true, battle: true }];
    expect(modes.map(planBMZSessionMode)).toEqual([0, 0, 1, 2, 3]);
    expect(planBMZSessionMode({ practice: true, autoPlay: true })).toBe(1);
  });

  it('takes a replay for a normal play, and a course for one or an AUTO PLAY', () => {
    expect(planBMZSessionMode({ replay: true, practice: true, autoPlay: true })).toBe(0);
    expect(planBMZSessionMode({ course: true, practice: true })).toBe(0);
    expect(planBMZSessionMode({ course: true, autoPlay: true, battle: true })).toBe(2);
  });

  it('is a number and an image index, hidden where the screen does not know it', () => {
    expect(resolveBMZNumber(1970, { sessionMode: 3 })).toBe(3);
    expect(resolveBMZIndex(1970, { sessionMode: 0 })).toBe(0);
    expect(resolveBMZIndex(1970, {})).toBe(BEATORAJA_HIDDEN_INDEX);
  });
});

describe('the difficulty tables', () => {
  it('are listed together and one by one, up to ten', () => {
    const tableLevels = Array.from({ length: 12 }, (_, index) => `sl${index}`);
    expect(resolveBMZText(20400, { tableLevels: ['★11', 'sl7'] })).toBe('★11 sl7');
    expect(resolveBMZText(20400, { tableLevels })).toBe(tableLevels.join(' '));
    expect([20401, 20410].map((id) => resolveBMZText(id, { tableLevels }))).toEqual(['sl0', 'sl9']);
    expect(resolveBMZText(20411, { tableLevels })).toBeUndefined();
    expect(resolveBMZOps({ tableLevels })).toContain(20411);
  });

  it('are empty for a chart no table lists', () => {
    for (const facts of [{}, { tableLevels: [] }]) {
      expect([20400, 20401, 20410].map((id) => resolveBMZText(id, facts))).toEqual(['', '', '']);
      expect(resolveBMZOps(facts)).not.toContain(20411);
    }
  });
});

describe('the long notes and the ruleset', () => {
  it('tells an AUTO policy with its default from a forced one', () => {
    const auto = { longNotes: { longNoteMode: 'CN', longNoteOverride: 'AUTO' } } as const;
    const forced = { longNotes: { longNoteMode: 'CN', longNoteOverride: 'FORCE_HCN' } } as const;
    expect([auto, forced].map((facts) => resolveBMZNumber(BMZ_NUM.LN_POLICY, facts))).toEqual([1, 5]);
    expect([auto, forced].map((facts) => resolveBMZText(BMZ_NUM.LN_POLICY, facts))).toEqual(['AUTO(CN)', 'FORCE(HCN)']);
    expect(resolveBMZOps(auto)).toEqual([1973, 19159, 19152, 19157]);
    expect(resolveBMZOps(forced)).toEqual([1973, 19159, 19156, 19158]);
  });

  it('lights the kinds of long note a chart has, and that it is known to have none', () => {
    expect(resolveBMZOps({ longNoteProfile: 0 })).toEqual([1973, 19196]);
    const mixed = BMZ_LONG_NOTE_KIND.UNDEFINED | BMZ_LONG_NOTE_KIND.HCN;
    expect(resolveBMZOps({ longNoteProfile: mixed })).toEqual([1973, 19196, 19191, 19194, 19195]);
  });

  it('knows the rulesets BMZ has too, and no other', () => {
    const names = ['beatoraja', 'lr2', 'dx', 'other'].map((judgeRuleset) =>
      resolveBMZText(BMZ_NUM.RULE, { judgeRuleset }),
    );
    expect(names).toEqual(['beatoraja', 'LR2', 'DX', '']);
    expect(resolveBMZOps({ judgeRuleset: 'lr2' })).toEqual([1973, 1991]);
    expect(resolveBMZIndex(BMZ_NUM.RULE, { judgeRuleset: 'other' })).toBe(BEATORAJA_HIDDEN_INDEX);
  });
});

describe('the grades around a score', () => {
  const numbers = (exScore: number, total = 1000) =>
    [1974, 1975, 1976, 1977, 1978, 1979, 1980].map((id) => resolveBMZNumber(id, { score: { exScore, total } }));

  it('has the current, the next and the nearest one, each with the distance to its border', () => {
    // A starts at 1334 and AA at 1556 of 2000.
    expect(numbers(1400)).toEqual([5, 6, 5, 66, -156, 66, 66]);
    expect(numbers(1550)).toEqual([5, 6, 6, 216, -6, -6, 6]);
    expect(resolveBMZText(BMZ_NUM.GRADE_NEAREST, { score: { exScore: 1550, total: 1000 } })).toBe('AA');
  });

  it('ends at MAX, and has none without notes', () => {
    expect(numbers(2000)).toEqual([8, 8, 8, 0, 0, 0, 0]);
    expect(numbers(0, 0).every((value) => value === undefined)).toBe(true);
    expect(resolveBMZOps({ score: { exScore: 0, total: 0 } })).toEqual([1973]);
  });

  it('lights a score on a border', () => {
    expect(resolveBMZOps({ score: { exScore: 1334, total: 1000 } })).toEqual([1973, 1985, 1981, 1983]);
  });
});

describe('a course and the first play', () => {
  it("shows each stage's figures, and none for a stage not reached", () => {
    const courseStages = [{ exScore: 150, gauge: 80.9, missCount: 3, notes: 100 }, {}];
    const read = (id: number) => resolveBMZNumber(id, { courseStages });
    expect([19100, 19110, 19120, 19130, 19140].map(read)).toEqual([2, 150, 80, 3, 7500]);
    expect([19111, 19121, 19131, 19141, 19112].map(read)).toEqual(Array(5).fill(undefined));
  });

  it('lights the first play only when it is one', () => {
    expect(resolveBMZOps({ firstPlay: true })).toContain(BMZ_OP.FIRST_PLAY);
    expect(resolveBMZOps({ firstPlay: false })).not.toContain(BMZ_OP.FIRST_PLAY);
  });

  it("leaves beatoraja's ids alone", () => {
    expect(resolveBMZNumber(160, {})).toBeUndefined();
    expect(resolveBMZIndex(308, {})).toBeUndefined();
    expect(resolveBMZText(10, {})).toBeUndefined();
  });
});
