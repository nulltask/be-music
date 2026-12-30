import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { recordPlayFromResult } from '@be-music/player-engine/records';
import { type BeMusicReplay, createReplayRules } from '@be-music/player-engine/replay';
import { resolveClearLamp } from '@be-music/player-engine/ruleset';
import {
  DEFAULT_PLAY_OPTIONS,
  type CourseView,
  type JudgmentKind,
  type PlayResult,
} from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { LR2_BARGRAPH, LR2_BUTTON, LR2_NUM, LR2_OP, LR2_TEXT, LR2_TIMER } from '../ids/index.ts';
import type { LR2BestRecord } from './chart-facts.ts';
import {
  resolveLR2GraphReveal,
  resolveLR2ResultState,
  resolveLR2ResultTimers,
  showsLR2RankingCounts,
} from './result.ts';

/** The facts of the skins a result is shown with: the played skin's `#FLIPRESULT` and the result skin's options. */
interface SkinFacts {
  flipResult?: boolean;
  customOps?: number[];
}

function makeSkin(flipResult = false): SkinFacts {
  return { flipResult };
}

/** The result ops of `result` on a skin, for a result of `course` when given. */
function resultOps(result: PlayResult, skin: SkinFacts, course?: CourseView): ReadonlySet<number> {
  return resolveLR2ResultState({
    result,
    ...(skin.flipResult !== undefined ? { flipResult: skin.flipResult } : {}),
    ...(skin.customOps !== undefined ? { customOps: skin.customOps } : {}),
    ...(course !== undefined ? { course } : {}),
  }).ops;
}

interface SongOverrides {
  modeHint?: string;
  player?: number;
  difficulty?: number;
  channels?: string[];
  chartPath?: string;
}

interface ResultOverrides extends SongOverrides {
  cleared?: boolean;
  lamp?: PlayResult['lamp'];
  perfect?: number;
  exScore?: number;
  total?: number;
  bad?: number;
  poor?: number;
  emptyPoor?: number;
}

/**
 * Builds a `PlayResult` with sensible defaults. The fields the result ops read are:
 * `cleared`, score counts, `song.chart.bmson.info.modeHint`, `song.chart.events`, `song.chart.bms.player`,
 * `song.chart.metadata.difficulty`. Other fields are filler so the type checks.
 */
function makeResult(overrides: ResultOverrides = {}): PlayResult {
  const chart: BeMusicJSON = createEmptyJSON();
  if (overrides.modeHint !== undefined) {
    chart.bmson.info ??= {};
    chart.bmson.info.modeHint = overrides.modeHint;
  }
  if (overrides.player !== undefined) {
    chart.bms.player = overrides.player;
  }
  if (overrides.difficulty !== undefined) {
    chart.metadata.difficulty = overrides.difficulty;
  }
  if (overrides.channels) {
    // BeMusicPosition is a `[numerator, denominator]` tuple; `[0, 1]` pins the event at measure-start which is fine for
    // tests that only care about which channels exist.
    chart.events = overrides.channels.map((channel) => ({ measure: 0, position: [0, 1], channel, value: '01' }));
  }
  const total = overrides.total ?? 100;
  const cleared = overrides.cleared ?? true;
  const result = {
    cleared,
    score: {
      total,
      perfect: overrides.perfect ?? 0,
      great: 0,
      good: 0,
      bad: overrides.bad ?? 0,
      poor: overrides.poor ?? 0,
      emptyPoor: overrides.emptyPoor ?? 0,
      exScore: overrides.exScore ?? 0,
      score: 0,
    },
    maxCombo: 0,
    gauge: 80,
    finalGauge: { current: 80, max: 100, border: 80 },
    assisted: false,
    savesScore: true,
    battleMode: 'OFF' as const,
    playSeconds: 60,
    chart: {
      id: 'test:song',
      sourceId: 'test',
      sourceLabel: 'test',
      sourceKind: 'files' as const,
      chartPath: overrides.chartPath ?? 'test/song.bms',
      directoryLabel: 'test',
      fileLabel: 'song.bms',
      title: 'Test',
      totalNotes: total,
      chart,
    },
    gaugeHistory: [],
    scoreHistory: [],
  };
  // The lamp and the BP as the result builder works them out.
  const { missCount } = recordPlayFromResult(result);
  return { ...result, missCount, lamp: overrides.lamp ?? resolveClearLamp({ cleared, score: result.score }) };
}

/** The early and late hits of a result, with those not given at 0. */
function earlyLate(counts: Partial<Record<JudgmentKind, [early: number, late: number]>>): PlayResult['earlyLate'] {
  const of = (kind: JudgmentKind) => ({ early: counts[kind]?.[0] ?? 0, late: counts[kind]?.[1] ?? 0 });
  return { PERFECT: of('PERFECT'), GREAT: of('GREAT'), GOOD: of('GOOD'), BAD: of('BAD'), POOR: of('POOR') };
}

describe('resolveLR2ResultState ops', () => {
  it('keeps REPLAY PLAYING (op 84) on for the result of a replay, REPLAY OFF (op 82) otherwise', () => {
    const live = resultOps(makeResult({ cleared: true }), {});
    expect(live.has(LR2_OP.REPLAY_OFF)).toBe(true);
    expect(live.has(LR2_OP.REPLAY_PLAYING)).toBe(false);
    const replay = resultOps({ ...makeResult({ cleared: true }), fromReplay: true }, {});
    expect(replay.has(LR2_OP.REPLAY_PLAYING)).toBe(true);
    expect(replay.has(LR2_OP.REPLAY_OFF)).toBe(false);
  });

  it('keeps AUTOPLAY (op 33) on for the result of a full AUTO play, AUTOPLAY OFF (op 32) otherwise', () => {
    const live = resultOps(makeResult({ cleared: true }), {});
    expect(live.has(LR2_OP.AUTOPLAY_OFF)).toBe(true);
    expect(live.has(LR2_OP.AUTOPLAY_ON)).toBe(false);
    const auto = resultOps({ ...makeResult({ cleared: true }), autoPlay: true }, {});
    expect(auto.has(LR2_OP.AUTOPLAY_ON)).toBe(true);
    expect(auto.has(LR2_OP.AUTOPLAY_OFF)).toBe(false);
  });

  // -- CUSTOMOPTION defaults --------------------------------------- LITONE4 (and many 1920×1080 LR2 themes) gates a
  // large fraction of its result chrome on `#IF,<customOptionDefault>` blocks. The runtime op set MUST include the
  // skin's CUSTOMOPTION default values or those elements get filtered out at render time. Mirrors how
  // `resolveLR2SelectState` / `resolveLR2PlayState` feed the same defaults into their op sets.
  describe('skin CUSTOMOPTION defaults', () => {
    it('adds every custom option to the op set', () => {
      const ops = resultOps(makeResult({ cleared: true }), { customOps: [984, 990, 996] });
      expect(ops.has(984)).toBe(true);
      expect(ops.has(990)).toBe(true);
      expect(ops.has(996)).toBe(true);
    });
  });

  // -- Cleared / failed gating (op 90 / 91) ------------------------- The default LR2 result skin gates the chrome
  // atlas (parts.tga vs parts_fail.tga) and the big "CLEARED" / "FAILED" graphic on these. Exactly one must be set per
  // result.
  describe('cleared / failed', () => {
    it('sets op 90 (cleared) when data.cleared is true', () => {
      const ops = resultOps(makeResult({ cleared: true }), makeSkin());
      expect(ops.has(LR2_OP.RESULT_CLEAR)).toBe(true);
      expect(ops.has(LR2_OP.RESULT_FAIL)).toBe(false);
    });

    it('sets op 91 (failed) when data.cleared is false', () => {
      const ops = resultOps(makeResult({ cleared: false }), makeSkin());
      expect(ops.has(LR2_OP.RESULT_FAIL)).toBe(true);
      expect(ops.has(LR2_OP.RESULT_CLEAR)).toBe(false);
    });
  });

  // -- Clear lamp (op 101..105) ------------------------------------- The lamp determines which "STAGE CLEARED" /
  // "FAILED" / "FULL COMBO" graphic shows: the play's lamp on LR2's lamps.
  describe('clear lamp', () => {
    it('lights the play’s lamp on LR2’s lamps', () => {
      const lampOp = (lamp: PlayResult['lamp']) =>
        [...resultOps(makeResult({ cleared: lamp !== 'FAILED', bad: 1, lamp }), makeSkin())].filter(
          (op) => op >= LR2_OP.LAMP_FAILED && op <= LR2_OP.LAMP_FULL_COMBO,
        );
      expect(lampOp('FAILED')).toEqual([LR2_OP.LAMP_FAILED]);
      expect(lampOp('ASSIST_EASY')).toEqual([LR2_OP.LAMP_EASY]);
      expect(lampOp('EASY')).toEqual([LR2_OP.LAMP_EASY]);
      expect(lampOp('NORMAL')).toEqual([LR2_OP.LAMP_NORMAL]);
      expect(lampOp('HARD')).toEqual([LR2_OP.LAMP_HARD]);
      expect(lampOp('EX_HARD')).toEqual([LR2_OP.LAMP_HARD]);
      expect(lampOp('FULL_COMBO')).toEqual([LR2_OP.LAMP_FULL_COMBO]);
      expect(lampOp('MAX')).toEqual([LR2_OP.LAMP_FULL_COMBO]);
    });

    it('selects FAILED lamp when not cleared', () => {
      const ops = resultOps(makeResult({ cleared: false }), makeSkin());
      expect(ops.has(LR2_OP.LAMP_FAILED)).toBe(true);
      expect(ops.has(LR2_OP.LAMP_FULL_COMBO)).toBe(false);
    });

    it('selects FULL COMBO lamp when cleared with zero BAD/POOR', () => {
      const ops = resultOps(makeResult({ cleared: true, bad: 0, poor: 0, perfect: 50, total: 50 }), makeSkin());
      expect(ops.has(LR2_OP.LAMP_FULL_COMBO)).toBe(true);
      expect(ops.has(LR2_OP.LAMP_NORMAL)).toBe(false);
    });

    it('selects NORMAL CLEARED lamp when cleared but combo broke', () => {
      const ops = resultOps(makeResult({ cleared: true, bad: 1 }), makeSkin());
      expect(ops.has(LR2_OP.LAMP_NORMAL)).toBe(true);
      expect(ops.has(LR2_OP.LAMP_FULL_COMBO)).toBe(false);
    });

    it('treats POOR-only plays as combo-broken (not full combo)', () => {
      const ops = resultOps(makeResult({ cleared: true, bad: 0, poor: 1 }), makeSkin());
      expect(ops.has(LR2_OP.LAMP_NORMAL)).toBe(true);
      expect(ops.has(LR2_OP.LAMP_FULL_COMBO)).toBe(false);
    });
  });

  // -- Result rank (op 300..308 NOW + 340..347 NEXT + 320..328 PREV) The result skin gates rank graphics on the **300 /
  // 340** ranges (current / after-update), NOT the 200..207 select-screen range. An earlier revision of the renderer
  // set 200..207 and every rank panel stayed hidden. These tests lock in the correct mapping.
  describe('result rank', () => {
    it('maps EX rate >= 8/9 to AAA on both NOW (300) and NEXT (340)', () => {
      // total=100 → ex max 200; exScore 178 = 89% > 8/9 ≈ 88.9%.
      const ops = resultOps(makeResult({ total: 100, exScore: 178 }), makeSkin());
      expect(ops.has(LR2_OP.RESULT_RANK_AAA)).toBe(true);
      expect(ops.has(LR2_OP.UPDATED_RANK_AAA)).toBe(true);
    });

    it('maps EX rate < 1/9 (and > 0) to F (NOW=307, NEXT=347)', () => {
      // exScore 10 / 200 = 5% — below all thresholds.
      const ops = resultOps(makeResult({ total: 100, exScore: 10 }), makeSkin());
      expect(ops.has(LR2_OP.RESULT_RANK_F)).toBe(true);
      expect(ops.has(LR2_OP.UPDATED_RANK_AAA + 7)).toBe(true);
    });

    it('reads EX score 0 and an empty chart as 308, with no updated rank for a chart without notes', () => {
      // OpenLR2 `GetOptionFlag_dst` 300-308 and 340-347.
      const zero = resultOps(makeResult({ total: 100, exScore: 0 }), makeSkin());
      expect(zero.has(LR2_OP.RESULT_RANK_AAA + 8)).toBe(true);
      expect(zero.has(LR2_OP.RESULT_RANK_F)).toBe(false);
      const empty = resultOps(makeResult({ total: 0, exScore: 0 }), makeSkin());
      expect(empty.has(LR2_OP.RESULT_RANK_AAA + 8)).toBe(true);
      expect([...empty].filter((op) => op >= 340 && op <= 347)).toEqual([]);
    });

    it('lights the rank before the play (320-327) only against a record', () => {
      const previous = (record?: LR2BestRecord) =>
        [
          ...resolveLR2ResultState({
            result: makeResult({ total: 100, exScore: 200 }),
            ...(record !== undefined ? { record } : {}),
          }).ops,
        ].filter((op) => op >= 320 && op <= 328);
      expect(previous()).toEqual([]);
      expect(previous({ lamp: 'EASY', exScore: 160 })).toEqual([LR2_OP.PREVIOUS_RANK_AA]);
      expect(previous({ lamp: 'FAILED', exScore: 0 })).toEqual([LR2_OP.PREVIOUS_RANK_F]);
    });
  });

  // -- Updated flags (op 330..335) --------------------------------- The play against the record from before it.
  describe('updated flags', () => {
    const updates = (result: PlayResult, record?: LR2BestRecord) =>
      [...resolveLR2ResultState({ result, ...(record !== undefined ? { record } : {}) }).ops]
        .filter((op) => op >= 330 && op <= 335)
        .sort((a, b) => a - b);
    const played = (exScore: number, maxCombo: number, bad: number): PlayResult => ({
      ...makeResult({ total: 100, exScore, perfect: 100 - bad, bad }),
      maxCombo,
    });

    it('lights only the EX score and the max combo on a first play: there was no rank and no BAD + POOR to beat', () => {
      expect(updates(played(150, 40, 5))).toEqual([LR2_OP.SCORE_UPDATED, LR2_OP.MAX_COMBO_UPDATED]);
      expect(updates(makeResult())).toEqual([]);
    });

    it('lights each best the play beat, and none it only equalled', () => {
      const record = { lamp: 'EASY' as const, exScore: 150, maxCombo: 40, missCount: 5 };
      expect(updates(played(150, 40, 5), record)).toEqual([]);
      expect(updates(played(151, 40, 5), record)).toEqual([LR2_OP.SCORE_UPDATED]);
      expect(updates(played(100, 41, 5), record)).toEqual([LR2_OP.MAX_COMBO_UPDATED]);
      expect(updates(played(100, 10, 4), record)).toEqual([LR2_OP.MIN_BP_UPDATED]);
      expect(updates(played(180, 40, 5), record)).toEqual([LR2_OP.SCORE_UPDATED, LR2_OP.RANK_UPDATED]);
    });
  });

  // -- Result flip (op 350 / 351) ----------------------------------- 350 = `#FLIPRESULT` not declared (default), 351 =
  // declared. Skins gate side-specific panels on these; setting BOTH would double-render. Mutual exclusivity is the
  // contract.
  describe('result flip', () => {
    it('sets RESULT_FLIP_DISABLED when the skin does not declare #FLIPRESULT', () => {
      const ops = resultOps(makeResult(), makeSkin(false));
      expect(ops.has(LR2_OP.RESULT_FLIP_OFF)).toBe(true);
      expect(ops.has(LR2_OP.RESULT_FLIP_ON)).toBe(false);
    });

    it('flips to RESULT_FLIP_ENABLED when the skin declares #FLIPRESULT', () => {
      const ops = resultOps(makeResult(), makeSkin(true));
      expect(ops.has(LR2_OP.RESULT_FLIP_ON)).toBe(true);
      expect(ops.has(LR2_OP.RESULT_FLIP_OFF)).toBe(false);
    });
  });

  // -- Key mode (dual range: SELECT 160..164 + KEYCONFIG 400..402) Different skin authors gate either way. Both ranges
  // have to be set so a skin that uses op 160 (7K) AND a skin that uses op 400 (7+14K) both render their per-keymode
  // panels.
  describe('key mode', () => {
    it('sets 160 (7K) and 400 (7+14K) for an SP-7K chart', () => {
      // 7K means the chart uses key 6/7 (channels 18 / 19).
      const ops = resultOps(makeResult({ channels: ['11', '12', '13', '14', '15', '18', '19'] }), makeSkin());
      expect(ops.has(LR2_OP.KEYS_7)).toBe(true);
      expect(ops.has(LR2_OP.KEY_CONFIG_7_14)).toBe(true);
      expect(ops.has(LR2_OP.KEYS_5)).toBe(false);
    });

    it('sets 161 (5K) and 402 (5+10K) for an SP-5K chart (no channel 18/19)', () => {
      const ops = resultOps(makeResult({ channels: ['11', '12', '13', '14', '15'] }), makeSkin());
      expect(ops.has(LR2_OP.KEYS_5)).toBe(true);
      expect(ops.has(LR2_OP.KEY_CONFIG_5_10)).toBe(true);
    });

    it('sets 162 (14K) and 400 for a DP-14K chart (#PLAYER 3 + 6/7 keys)', () => {
      const ops = resultOps(makeResult({ player: 3, channels: ['11', '18', '21', '28'] }), makeSkin());
      expect(ops.has(LR2_OP.KEYS_14)).toBe(true);
      expect(ops.has(LR2_OP.KEY_CONFIG_7_14)).toBe(true);
    });

    it('sets 163 (10K) and 402 for a DP-10K chart (#PLAYER 3, no 6/7)', () => {
      const ops = resultOps(makeResult({ player: 3, channels: ['11', '21'] }), makeSkin());
      expect(ops.has(LR2_OP.KEYS_10)).toBe(true);
      expect(ops.has(LR2_OP.KEY_CONFIG_5_10)).toBe(true);
    });

    it('sets 164 (9K) and 401 for a .pms chart, whose 2x lanes are 9 KEY buttons', () => {
      const ops = resultOps(
        makeResult({ chartPath: 'test/song.pms', channels: ['11', '12', '13', '14', '15', '22', '23', '24', '25'] }),
        makeSkin(),
      );
      expect(ops.has(LR2_OP.KEYS_9)).toBe(true);
      expect(ops.has(LR2_OP.KEY_CONFIG_9)).toBe(true);
      expect(ops.has(LR2_OP.KEYS_10)).toBe(false);
    });

    it.each(['D8', '39'])('reads the key mode from the lanes, that of a %s object included', (channel) => {
      const lanes = ['11', '12', '13', '14', '15', '16'];
      expect(resultOps(makeResult({ channels: lanes }), makeSkin()).has(LR2_OP.KEYS_5)).toBe(true);
      const ops = resultOps(makeResult({ channels: [...lanes, channel] }), makeSkin());
      expect(ops.has(LR2_OP.KEYS_5)).toBe(false);
      expect(ops.has(LR2_OP.KEYS_7)).toBe(true);
    });

    it('counts #LNTYPE long-note lanes toward the key mode', () => {
      const ops = resultOps(makeResult({ channels: ['11', '12', '13', '14', '15', '58'] }), makeSkin());
      expect(ops.has(LR2_OP.KEYS_7)).toBe(true);
    });

    it('honors bmson modeHint over channel detection', () => {
      const ops = resultOps(makeResult({ modeHint: 'beat-9k' }), makeSkin());
      expect(ops.has(LR2_OP.KEYS_9)).toBe(true);
      expect(ops.has(LR2_OP.KEY_CONFIG_9)).toBe(true);
    });
  });

  // -- Difficulty (op 150..155) ------------------------------------ The default skin's `#IF,400,152` (7+14K NORMAL)
  // per-difficulty panel relies on this. Verify each chart difficulty maps to the matching slot, and that "no
  // difficulty declared" reads as LR2's undefined (150).
  describe('difficulty echo', () => {
    it('sets DIFFICULTY_HYPER (153) for difficulty=3', () => {
      const ops = resultOps(makeResult({ difficulty: 3 }), makeSkin());
      expect(ops.has(LR2_OP.DIFFICULTY_HYPER)).toBe(true);
    });

    it('lights DIFFICULTY_UNDEFINED when no difficulty is named or estimated', () => {
      const ops = resultOps(makeResult({ difficulty: undefined, total: 0 }), makeSkin());
      expect(ops.has(LR2_OP.DIFFICULTY_UNDEFINED)).toBe(true);
      expect(ops.has(LR2_OP.DIFFICULTY_NORMAL)).toBe(false);
    });

    it('lights the difficulty estimated from the note count when the chart names none', () => {
      const ops = resultOps(makeResult({ difficulty: undefined, total: 1500 }), makeSkin());
      expect(ops.has(LR2_OP.DIFFICULTY_ANOTHER)).toBe(true);
    });
  });

  describe('course', () => {
    const course = { kind: 'grade' as const, title: 'Dan', stages: [{ title: 'A' }, { title: 'B' }] };

    it('lights the course and kind ops on the course result', () => {
      const ops = resultOps(makeResult(), makeSkin(), course);
      expect([290, 293].every((op) => ops.has(op))).toBe(true);
      expect(ops.has(280) || ops.has(289)).toBe(false);
    });

    it("adds the stage op on a course stage's result", () => {
      expect(resultOps(makeResult(), makeSkin(), { ...course, stageIndex: 0 }).has(280)).toBe(true);
      expect(resultOps(makeResult(), makeSkin(), { ...course, stageIndex: 1 }).has(289)).toBe(true);
    });

    it('lights no course op outside a course', () => {
      expect(resultOps(makeResult(), makeSkin()).has(290)).toBe(false);
    });
  });
});

describe('resolveLR2ResultState ops off the play', () => {
  it('lights what LR2 keeps lit from select on: the bar, the options and the player’s facts on the chart', () => {
    const { ops } = resolveLR2ResultState({
      result: { ...makeResult({ difficulty: 3, total: 100, exScore: 150 }), gaugeType: 'HARD' },
      options: { ...DEFAULT_PLAY_OPTIONS, bga: 'OFF', scoreGraph: true },
      readme: true,
      ranking: { players: 10, clearedPlayers: 4, myRank: 2 },
    });
    for (const op of [
      LR2_OP.SONG_BAR,
      LR2_OP.PLAYABLE_BAR,
      LR2_OP.NO_PANEL,
      LR2_OP.BGA_OFF,
      LR2_OP.SCORE_GRAPH_ON,
      LR2_OP.GAUGE_1P_RED,
      LR2_OP.EXTRA_MODE_OFF,
      LR2_OP.AUTO_SCRATCH_1P_OFF,
      LR2_OP.HAS_TEXT,
      LR2_OP.ONLINE,
      LR2_OP.LOADING,
      LR2_OP.NO_STAGEFILE,
      LR2_OP.RANKING_HIDDEN,
    ]) {
      expect(ops.has(op), `op ${op}`).toBe(true);
    }
    expect(ops.has(LR2_OP.LOADED)).toBe(false);
  });

  it('lights the gauge op of the gauge played, by the name its ruleset gives it', () => {
    const gaugeOps = (gaugeType: string) => {
      const { ops } = resolveLR2ResultState({
        result: { ...makeResult({ difficulty: 3, total: 100, exScore: 150 }), gaugeType },
      });
      return [ops.has(LR2_OP.GAUGE_1P_NORMAL), ops.has(LR2_OP.GAUGE_1P_RED)];
    };
    for (const id of ['NORMAL', 'ASSISTED-EASY', 'EX-NORMAL']) expect(gaugeOps(id), id).toEqual([true, false]);
    for (const id of ['HAZARD', 'EX-HARD', 'EX-HAZARD']) expect(gaugeOps(id), id).toEqual([false, true]);
  });

  it('lights the secured ranks, the gauge range and who won', () => {
    const { ops } = resolveLR2ResultState({
      result: makeResult({ total: 100, exScore: 120, perfect: 60 }),
      target: { exScore: 178 },
    });
    for (const op of [223, 226, 303, 310, 343, LR2_OP.RESULT_LOSE, LR2_OP.GAUGE_1P_0_9 + 8, LR2_OP.RANK_1P_AAA]) {
      expect(ops.has(op), `op ${op}`).toBe(true);
    }
    expect(ops.has(222)).toBe(false);
    // A target judges no note and has no gauge.
    expect([...ops].some((op) => (op >= 210 && op <= 217) || (op >= 250 && op <= 260))).toBe(false);
  });

  it('saves nothing of an AUTO play or a practice, and lights a saved play’s lamp over the record’s', () => {
    const record = { lamp: 'EASY' as const, exScore: 100 };
    const lamps = (result: PlayResult) =>
      [...resolveLR2ResultState({ result, record }).ops].filter((op) => op >= 100 && op <= 105);
    const result = { ...makeResult({ exScore: 150, bad: 1 }), lamp: 'HARD' as const };
    expect(lamps(result)).toEqual([LR2_OP.LAMP_HARD]);
    expect(lamps({ ...result, autoPlay: true })).toEqual([LR2_OP.LAMP_EASY]);
    expect(lamps({ ...result, practice: true })).toEqual([LR2_OP.LAMP_EASY]);
    expect(lamps({ ...result, lamp: 'FAILED' })).toEqual([LR2_OP.LAMP_EASY]);
  });
});

it('reads the BP the result says (177, 178, op 332), which its judgments alone cannot tell', () => {
  // 41 of 100 notes judged, 59 never reached, 4 BAD and 10 POOR, three of them empty.
  const failed = makeResult({ cleared: false, perfect: 30, bad: 4, poor: 10, emptyPoor: 3, exScore: 60 });
  expect(resolveLR2ResultState({ result: { ...failed, judgedPoor: 7, missCount: 73 } }).number(177)).toBe(73);
  // A full combo of the 8 notes of the `#CONDITIONAL` branches taken, on a chart whose `#DEFAULT` ones have 10.
  const played = makeResult({ total: 10, perfect: 8, exScore: 16 });
  const taken = { ...played, score: { ...played.score, playedNoteCount: 8, fullCombo: true }, missCount: 0 };
  const state = resolveLR2ResultState({ result: taken, record: { lamp: 'EASY', exScore: 10, missCount: 1 } });
  expect([177, 178].map((num) => state.number(num))).toEqual([0, -1]);
  expect(state.ops.has(LR2_OP.MIN_BP_UPDATED)).toBe(true);
});

describe('resolveLR2ResultState against a record', () => {
  const result: PlayResult = {
    ...makeResult({ total: 100, exScore: 150, perfect: 60, bad: 2, poor: 5, emptyPoor: 3 }),
    judgedPoor: 2,
    maxCombo: 77,
  };
  const scored = { ...result.score, great: 30, score: 140_000 };
  const withGreats = { ...result, score: scored, missCount: 13 };
  const record = { lamp: 'EASY' as const, exScore: 120, maxCombo: 90, missCount: 20, playCount: 4 };
  // 94 notes judged, 6 never reached: 6 + 2 BAD + 5 POOR, the empty ones among them.
  it.each([
    [LR2_NUM.RESULT_EXSCORE_BEFORE, 120, 0],
    [LR2_NUM.RESULT_EXSCORE, 150, 150],
    [LR2_NUM.RESULT_EXSCORE_DIFF, 30, 150],
    [LR2_NUM.RESULT_MAX_COMBO_BEFORE, 90, 0],
    [LR2_NUM.RESULT_MAX_COMBO, 77, 77],
    [LR2_NUM.RESULT_MAX_COMBO_DIFF, -13, 77],
    [LR2_NUM.RESULT_MIN_BP_BEFORE, 20, 0],
    [LR2_NUM.RESULT_MIN_BP, 13, 13],
    [LR2_NUM.RESULT_MIN_BP_DIFF, -7, 13],
    [LR2_NUM.RESULT_RATE_BEFORE, 60, 0],
    [LR2_NUM.RESULT_RATE_BEFORE_AFTERDOT, 0, 0],
    // The best record is the one after the play.
    [LR2_NUM.BEST_EXSCORE, 150, 150],
    [LR2_NUM.BEST_MAX_COMBO, 90, 77],
    [LR2_NUM.BEST_MIN_BP, 13, 13],
    [LR2_NUM.PLAY_COUNT, 5, 1],
    [LR2_NUM.BEST_PERFECT, 60, 60],
    [LR2_NUM.POOR, 5, 5],
    // The pace to beat is the record the play met.
    [LR2_NUM.HIGH_SCORE, 120, 0],
    [LR2_NUM.HIGH_SCORE_DIFF, 30, 150],
  ])('reads number %i as %i, and as %i on a first play', (num, value, first) => {
    expect(resolveLR2ResultState({ result: withGreats, record }).number(num)).toBe(value);
    expect(resolveLR2ResultState({ result: withGreats }).number(num)).toBe(first);
  });

  it('reads the play against its target, and fills the second player with it', () => {
    const state = resolveLR2ResultState({ result: withGreats, target: { exScore: 160, name: 'GHOST' } });
    expect(state.number(LR2_NUM.TARGET_SCORE)).toBe(160);
    expect(state.number(LR2_NUM.TARGET_SCORE_DIFF)).toBe(-10);
    expect(state.number(LR2_NUM.EXSCORE_DIFF)).toBe(-10);
    expect(state.number(LR2_NUM.EXSCORE_2P)).toBe(160);
    expect(state.text(LR2_TEXT.RIVAL)).toBe('GHOST');
    expect(state.bargraph(LR2_BARGRAPH.TARGET_SCORE)).toBe(0.8);
    expect(state.bargraph(LR2_BARGRAPH.TARGET_SCORE_FINAL)).toBe(0.8);
  });

  it('swaps the players on a flipped result, and keeps the record’s numbers on the play', () => {
    const state = resolveLR2ResultState({ result: withGreats, record, target: { exScore: 160 }, flipResult: true });
    expect(state.number(LR2_NUM.EXSCORE)).toBe(160);
    expect(state.number(LR2_NUM.EXSCORE_2P)).toBe(150);
    expect(state.number(LR2_NUM.PERFECT_2P)).toBe(60);
    expect(state.number(LR2_NUM.GAUGE_2P)).toBe(80);
    expect(state.number(LR2_NUM.RESULT_EXSCORE)).toBe(150);
    expect(state.number(LR2_NUM.RESULT_EXSCORE_DIFF)).toBe(30);
    expect(state.ops.has(LR2_OP.RESULT_WIN)).toBe(true);
    expect(state.ops.has(LR2_OP.GAUGE_2P_0_9 + 8)).toBe(true);
    // 150 of 200 is A, the rank of the play whose record it is.
    expect(state.ops.has(LR2_OP.UPDATED_RANK_AAA + 2)).toBe(true);
  });

  it('tells the internet ranking’s lamp counts by the shares a skin draws beside them', () => {
    const skin = (...nums: number[]) => ({ numbers: nums.map((num) => ({ source: { num } })) });
    expect(showsLR2RankingCounts(skin(212, 213))).toBe(true);
    expect(showsLR2RankingCounts(skin(219))).toBe(true);
    expect(showsLR2RankingCounts(skin(200, 212, 214, 216, 218, 221))).toBe(false);
  });

  it('reads OpenLR2’s FAST / SLOW, combo breaks and notes judged', () => {
    const state = resolveLR2ResultState({
      result: { ...withGreats, earlyLate: earlyLate({ GREAT: [20, 10], BAD: [0, 2] }) },
    });
    expect([212, 214, 216, 218].map((num) => state.number(num))).toEqual([20, 12, 4, 94]);
    // A skin that draws the internet ranking's lamp counts there gets those, of which there are none.
    const ranking = resolveLR2ResultState({ result: withGreats, rankingCounts: true });
    expect([212, 214, 216, 218].map((num) => ranking.number(num))).toEqual([0, 0, 0, 0]);
    // A result without them has the FAST and SLOW the play counted.
    const counted = resolveLR2ResultState({ result: { ...withGreats, fast: 3, slow: 1 } });
    expect(counted.bargraph(LR2_BARGRAPH.FAST_1P)).toBe(0.75);
  });

  it('answers the options’ buttons, labels and numbers', () => {
    const state = resolveLR2ResultState({ result, options: { ...DEFAULT_PLAY_OPTIONS, random1P: 'RANDOM' } });
    expect(state.button(LR2_BUTTON.RANDOM_1P)).toBe(2);
    expect(state.text(LR2_TEXT.OPTION_RANDOM_1P)).toBe('RANDOM');
    expect(state.number(LR2_NUM.HISPEED_1P)).toBe(Math.round(DEFAULT_PLAY_OPTIONS.hiSpeed * 100));
    expect(resolveLR2ResultState({ result }).button(LR2_BUTTON.RANDOM_1P)).toBeUndefined();
  });
});

describe('resolveLR2ResultState values', () => {
  it('reads this play’s score, counts, rates, combo and time; nothing before it', () => {
    const result = { ...makeResult({ total: 100, exScore: 150, perfect: 60, bad: 2, poor: 3 }), maxCombo: 77 };
    const state = resolveLR2ResultState({ result });
    expect(state.number(LR2_NUM.EXSCORE)).toBe(150);
    expect(state.number(LR2_NUM.BEST_EXSCORE)).toBe(150);
    expect(state.number(LR2_NUM.EXSCORE_MAX)).toBe(200);
    expect(state.number(LR2_NUM.TOTAL_RATE)).toBe(75);
    expect(state.number(LR2_NUM.PERFECT)).toBe(60);
    expect(state.number(LR2_NUM.BEST_PERFECT_RATE)).toBe(60);
    expect(state.number(LR2_NUM.MAX_COMBO)).toBe(77);
    expect(state.number(LR2_NUM.COMBO)).toBe(77);
    // The 35 notes never reached count, and nothing before the play reads 0 (OpenLR2 `SetObjectValue_Num` 176-178).
    expect(state.number(LR2_NUM.RESULT_MIN_BP)).toBe(40);
    expect(state.number(LR2_NUM.RESULT_MIN_BP_BEFORE)).toBe(0);
    expect(state.number(LR2_NUM.RESULT_MIN_BP_DIFF)).toBe(40);
    expect(state.number(LR2_NUM.RESULT_EXSCORE_BEFORE)).toBe(0);
    expect(state.number(LR2_NUM.GAUGE)).toBe(80);
    expect(state.number(LR2_NUM.PLAY_MINUTE)).toBe(1);
    expect(state.number(LR2_NUM.PLAY_SECOND)).toBe(0);
    // No internet ranking: LR2 draws 0.
    expect(state.number(LR2_NUM.IR_RANK)).toBe(0);
  });

  it('truncates the best record’s rates (73, 85-89) as LR2 draws them', () => {
    // 179 of 200 points is 89.5 %; 2 of 3 notes PGREAT is 66.6… %, 1 of 3 GREAT 33.3… %.
    const rated = resolveLR2ResultState({ result: makeResult({ total: 100, exScore: 179 }) });
    expect(rated.number(LR2_NUM.BEST_RATE)).toBe(89);
    const thirds = makeResult({ total: 3, exScore: 5, perfect: 2 });
    const state = resolveLR2ResultState({ result: { ...thirds, score: { ...thirds.score, great: 1 } } });
    expect(state.number(LR2_NUM.BEST_PERFECT_RATE)).toBe(66);
    expect(state.number(LR2_NUM.BEST_GREAT_RATE)).toBe(33);
    expect(state.number(LR2_NUM.BEST_POOR_RATE)).toBe(0);
    expect(resolveLR2ResultState({ result: makeResult({ total: 0, exScore: 0 }) }).number(LR2_NUM.BEST_RATE)).toBe(0);
  });

  it('draws the rate over the notes judged on 102 / 103 and over every note on 115 / 116', () => {
    // A play that failed after 95 of 100 notes: 150 of the 190 points judged (78.94 %), of the 200 of the chart (75 %).
    const result = makeResult({ cleared: false, total: 100, exScore: 150, perfect: 60, bad: 2, poor: 3 });
    const state = resolveLR2ResultState({ result: { ...result, score: { ...result.score, great: 30 } } });
    expect(state.number(LR2_NUM.SCORE_RATE)).toBe(78);
    expect(state.number(LR2_NUM.SCORE_RATE_AFTERDOT)).toBe(94);
    expect(state.number(LR2_NUM.TOTAL_RATE)).toBe(75);
    expect(state.number(LR2_NUM.TOTAL_RATE_AFTERDOT)).toBe(0);
  });

  it('reads the course’s stage levels and texts before the chart’s', () => {
    const course = { kind: 'grade' as const, title: 'Dan', stages: [{ title: 'A', level: 12 }] };
    const state = resolveLR2ResultState({ result: makeResult(), course });
    expect(state.number(LR2_NUM.COURSE_STAGE1_LEVEL)).toBe(12);
    expect(state.text(LR2_TEXT.COURSE_TITLE)).toBe('Dan');
    expect(state.text(LR2_TEXT.TITLE)).toBe('Test');
  });

  it('reads what became of the play in the internet ranking, and the place it moved to', () => {
    const state = resolveLR2ResultState({
      result: makeResult(),
      ranking: { players: 10, clearedPlayers: 5, myRank: 2, previousRank: 4 },
      rankingMessage: 'Score sent',
    });
    expect(state.text(LR2_TEXT.TITLE_ALT)).toBe('Score sent');
    expect(state.number(LR2_NUM.RESULT_IR_RANK)).toBe(2);
    expect(state.number(LR2_NUM.RESULT_IR_RANK_BEFORE)).toBe(4);
    expect(state.ops.has(LR2_OP.IR_RANK_UPDATED)).toBe(true);
    expect(resolveLR2ResultState({ result: makeResult() }).ops.has(LR2_OP.IR_RANK_UPDATED)).toBe(false);
  });

  it('lights the options the play cleared with beside the ones the record had', () => {
    const replay = {
      chart: { notes: [] },
      play: {
        mode: 'manual',
        rules: createReplayRules('lr2'),
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'HARD' },
        randomLane: { p1: 'MIRROR' },
        end: { reason: 'complete' },
      },
    } as unknown as BeMusicReplay;
    const { ops } = resolveLR2ResultState({
      result: { ...makeResult({ cleared: true, total: 100, exScore: 150 }), lamp: 'HARD', replay },
      record: { lamp: 'EASY', lr2ClearOptions: 1 << 3 },
    });
    expect([...ops].filter((op) => op >= 118 && op <= 145).sort((a, b) => a - b)).toEqual([
      LR2_OP.CLEARED_HARD,
      LR2_OP.CLEARED_EASY,
      LR2_OP.CLEARED_MIRROR,
      LR2_OP.CLEARED_NO_EFFECT,
    ]);
  });

  it('draws the chart’s texts, the INSANE level among them', () => {
    const state = resolveLR2ResultState({ result: makeResult({ difficulty: 5 }) });
    expect(state.text(LR2_TEXT.RIVAL)).toBe('NO TARGET');
    expect(state.text(LR2_TEXT.TITLE)).toBe('Test');
    // Text 20 is the internet ranking's message on the result screen: none without one.
    expect(state.text(LR2_TEXT.TITLE_ALT)).toBe('');
    expect(state.text(LR2_TEXT.ARTIST_ALT)).toBe(state.text(LR2_TEXT.ARTIST));
    expect(state.text(LR2_TEXT.DIFFICULTY)).toBe('5');
    expect(state.text(LR2_TEXT.INSANE_LEVEL)).toBe(state.text(LR2_TEXT.PLAY_LEVEL));
    expect(state.text(LR2_TEXT.TAG)).toBe('');
  });

  it('fills the bar graphs and sliders', () => {
    // At tempo 0.5: a 50 s chart takes 100 s to play.
    const time = { playSeconds: 25, chartSeconds: 50, playLengthSeconds: 100 };
    const result = { ...makeResult({ total: 100, exScore: 50 }), maxCombo: 25, ...time };
    const state = resolveLR2ResultState({ result });
    expect(state.bargraph(1)).toBe(0.25);
    expect(state.bargraph(2)).toBe(1);
    expect(state.bargraph(10)).toBe(0.25);
    // Graphs with nothing to show are empty, which LR2 does not draw.
    expect(state.bargraph(6)).toBe(0);
    expect(state.bargraph(25)).toBe(0.25);
    expect(state.bargraph(13)).toBe(0);
    expect(state.slider(6)).toBe(0.25);
    expect(state.slider(9)).toBeUndefined();
    expect(state.bargraph(3)).toBe(0);
    expect(state.bargraph(99)).toBeUndefined();
  });

  it('leaves the best record and the target empty, and draws the 2P graphs of a BATTLE play', () => {
    const solo = resolveLR2ResultState({ result: { ...makeResult({ total: 100, exScore: 50 }), maxCombo: 25 } });
    for (const type of [12, 13, 14, 15, 30, 37]) expect(solo.bargraph(type)).toBe(0);

    const secondPlayer = { ...makeResult({ total: 100, exScore: 150 }), maxCombo: 80 };
    const battle = resolveLR2ResultState({
      result: { ...makeResult({ total: 100, exScore: 50 }), maxCombo: 25, secondPlayer },
    });
    expect(battle.bargraph(14)).toBe(0.75);
    expect(battle.bargraph(37)).toBe(0.75);
    expect(battle.bargraph(35)).toBe(0.8);
    expect(battle.bargraph(12)).toBe(0);
    expect(battle.bargraph(15)).toBe(0);
  });
});

describe('resolveLR2ResultTimers', () => {
  const frame = (nowMs: number, steps: { graphShownAtMs?: number; updateShownAtMs?: number } = {}) => ({
    clock: { nowMs, enteredAtMs: 1000 },
    inputOpenAtMs: 1300,
    ...steps,
  });

  it('runs timer 0 from the entry, and timers 1 and 150 once input has opened', () => {
    expect([...resolveLR2ResultTimers(frame(1299))]).toEqual([[LR2_TIMER.SCENE_START, 1000]]);
    expect([...resolveLR2ResultTimers(frame(1300))]).toEqual([
      [LR2_TIMER.SCENE_START, 1000],
      [LR2_TIMER.START_INPUT, 1300],
      [LR2_TIMER.RESULT_GRAPH_START, 1300],
    ]);
  });

  it('runs timer 150 from where the skin starts its graphs, input open or not', () => {
    const graphs = { graphStartAtMs: 1100 };
    expect(resolveLR2ResultTimers({ ...frame(1099), ...graphs }).has(LR2_TIMER.RESULT_GRAPH_START)).toBe(false);
    const timers = resolveLR2ResultTimers({ ...frame(1200), ...graphs });
    expect(timers.get(LR2_TIMER.RESULT_GRAPH_START)).toBe(1100);
    expect(timers.has(LR2_TIMER.START_INPUT)).toBe(false);
  });

  it('runs timer 2 from when the screen leaves', () => {
    expect(resolveLR2ResultTimers(frame(5000)).has(LR2_TIMER.FADE_OUT)).toBe(false);
    expect(resolveLR2ResultTimers({ ...frame(5000), leaving: { atMs: 4900 } }).get(LR2_TIMER.FADE_OUT)).toBe(4900);
  });

  it('runs timer 151 from when the graphs showed and timer 152 from when the record update did', () => {
    const timers = resolveLR2ResultTimers(frame(5000, { graphShownAtMs: 2000, updateShownAtMs: 4000 }));
    expect(timers.get(LR2_TIMER.RESULT_GRAPH_END)).toBe(2000);
    expect(timers.get(LR2_TIMER.RESULT_UPDATE)).toBe(4000);
    expect(resolveLR2ResultTimers(frame(1500)).has(LR2_TIMER.RESULT_GRAPH_END)).toBe(false);
  });
});

describe('resolveLR2GraphReveal', () => {
  it('shows nothing before its timer or its start, then sweeps to all of it at its end', () => {
    expect(resolveLR2GraphReveal(undefined, 500, 2000)).toBe(0);
    expect(resolveLR2GraphReveal(499, 500, 2000)).toBe(0);
    expect(resolveLR2GraphReveal(1250, 500, 2000)).toBe(0.5);
    expect(resolveLR2GraphReveal(2000, 500, 2000)).toBe(1);
    expect(resolveLR2GraphReveal(9000, 500, 2000)).toBe(1);
  });

  it('shows all of a graph whose end is not after its start, once started', () => {
    expect(resolveLR2GraphReveal(0, 0, 0)).toBe(1);
    expect(resolveLR2GraphReveal(100, 200, 200)).toBe(0);
  });
});
