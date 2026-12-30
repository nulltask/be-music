import { createReplayRules } from '../replay/rules.ts';
import { describe, expect, test } from 'vite-plus/test';
import type { BeMusicReplay, ReplayNote } from '../replay/format.ts';
import { DEFAULT_BEATORAJA_CUSTOM_JUDGE } from '../ruleset/custom-judge.ts';
import type { RulesetId } from '../ruleset/definitions.ts';
import {
  ASSIST_CLASSES,
  applyRecordPolicyLamp,
  classifyReplayAssists,
  resolveAssistClass,
  resolveRecordPolicy,
  resolveReplayRecordPolicy,
  type AssistFinding,
  type AssistReplay,
} from './assist-policy.ts';

const note = (channel: string, extra: Partial<ReplayNote> = {}): ReplayNote => ({
  channel,
  type: 'normal',
  timeUs: 0,
  ...extra,
});

function replay(play: Partial<BeMusicReplay['play']> = {}, chart: Partial<AssistReplay['chart']> = {}): AssistReplay {
  const recorded: BeMusicReplay['play'] = {
    mode: 'manual',
    autoScratch: { p1: false, p2: false },
    rules: createReplayRules('lr2'),
    end: { reason: 'complete' },
    gauge: { p1: 'GROOVE' },
    inputSources: [],
    ...play,
  };
  return { chart: { notes: [note('11'), note('16')], ...chart }, play: recorded };
}

const classOf = (play: Partial<BeMusicReplay['play']>, chart: Partial<AssistReplay['chart']> = {}) =>
  resolveAssistClass(classifyReplayAssists(replay(play, chart)));

describe('classifyReplayAssists', () => {
  test('finds nothing in a play without assisted options', () => {
    expect(classifyReplayAssists(replay())).toEqual([]);
    expect(classOf({ randomLane: { p1: 'RANDOM', p2: 'MIRROR' }, dpFlip: true })).toBe('none');
    // RANDOM and S-RANDOM set no assist in any source, qualified or not.
    expect(
      classOf({ randomLane: { p1: 'beatoraja:S-RANDOM', p2: 'lr2:S-RANDOM' }, rules: createReplayRules('dx') }),
    ).toBe('none');
    // R-RANDOM (beatoraja ROTATE), SYNCHRONIZE / SYMMETRY RANDOM and M-RAN set no assist in their sources.
    expect(classOf({ randomLane: { p1: 'R-RANDOM' } })).toBe('none');
    expect(classOf({ randomLane: { p1: 'SYNCHRONIZE-RANDOM' } })).toBe('none');
  });

  test('the Long Note Override keeps no record once it changed a note, and only then', () => {
    const forced = { notes: [note('11', { type: 'long', endTimeUs: 1, lnMode: 3, sourceLNMode: 1 })] };
    expect(classifyReplayAssists(replay({ longNoteOverride: 'FORCE_HCN' }, forced))).toEqual([
      { option: 'long-note-override:FORCE_HCN', source: 'be-music', assistClass: 'no-save' },
    ]);
    expect(classOf({ longNoteOverride: 'FORCE_HCN' })).toBe('none');
    // An added CN is an assist by the kind the modifier gave it, whatever the override made of it.
    const added = { notes: [note('11', { type: 'long', generatedLongNote: true, lnMode: 1, sourceLNMode: 2 })] };
    expect(classOf({ longNotes: { modifier: 'ADD_CN', rate: 1 } }, added)).toBe('assist');
  });

  test('a 2P lane option counts only on a chart with a 2P side, except LR2 own (#1080)', () => {
    // beatoraja builds its 2P modifier only for a two-player mode; an SP chart arranges nothing on 2P.
    for (const p2 of ['SPIRAL', 'H-RANDOM', 'ALL-SCR', 'RANDOM-EX', 'beatoraja:CONVERGE'] as const)
      expect(classOf({ randomLane: { p1: 'OFF', p2 } })).toBe('none');
    expect(classOf({ randomLane: { p1: 'OFF', p2: 'SPIRAL' } }, { notes: [note('11'), note('21')] })).toBe('light');
    // LR2 caps the lamp for a 2P SCATTER or CONVERGE on any chart (OpenLR2 L9334).
    expect(classOf({ randomLane: { p1: 'OFF', p2: 'SCATTER' } })).toBe('light');
    expect(classOf({ randomLane: { p1: 'OFF', p2: 'lr2:CONVERGE' } })).toBe('light');
  });

  // Each option, classified by the rules of the source it comes from.
  test.each<[string, Partial<BeMusicReplay['play']>, Partial<AssistReplay['chart']>, string, string, string]>([
    [
      'LR2 AUTO SCRATCH',
      { autoScratch: { p1: true, p2: false }, rules: createReplayRules('lr2') },
      {},
      'auto-scratch',
      'lr2',
      'light',
    ],
    [
      'AC AUTO SCRATCH',
      { autoScratch: { p1: true, p2: false }, rules: createReplayRules('dx') },
      {},
      'auto-scratch',
      'dx',
      'light',
    ],
    [
      'AUTO SCRATCH under beatoraja',
      { autoScratch: { p1: true, p2: false }, rules: createReplayRules('beatoraja') },
      {},
      'auto-scratch',
      'lr2',
      'light',
    ],
    ['legacy combined AUTO SCRATCH', { autoScratch: { p1: true, p2: true } }, {}, 'auto-scratch', 'lr2', 'light'],
    ['HS-FIX CONSTANT', { view: { hsFix: 'CONSTANT' } }, {}, 'hs-fix-constant', 'lr2', 'light'],
    [
      'HS-FIX CONSTANT changed to',
      { viewChanges: [{ timeUs: 1, hsFix: 'CONSTANT' }] },
      {},
      'hs-fix-constant',
      'lr2',
      'light',
    ],
    ['SCATTER', { randomLane: { p1: 'SCATTER' } }, {}, 'SCATTER', 'lr2', 'light'],
    ['SCATTER (9KEY corrected)', { randomLane: { p2: 'SCATTER-CORRECTED' } }, {}, 'SCATTER-CORRECTED', 'lr2', 'light'],
    [
      'CONVERGE (9KEY corrected)',
      { randomLane: { p1: 'CONVERGE-CORRECTED' } },
      {},
      'CONVERGE-CORRECTED',
      'lr2',
      'light',
    ],
    [
      'LR2 CONVERGE',
      { randomLane: { p1: 'CONVERGE' }, rules: createReplayRules('lr2') },
      {},
      'CONVERGE',
      'lr2',
      'light',
    ],
    [
      'beatoraja CONVERGE',
      { randomLane: { p1: 'CONVERGE' }, rules: createReplayRules('beatoraja') },
      {},
      'CONVERGE',
      'beatoraja',
      'light',
    ],
    [
      'qualified CONVERGE',
      { randomLane: { p1: 'beatoraja:CONVERGE' }, rules: createReplayRules('lr2') },
      {},
      'CONVERGE',
      'beatoraja',
      'light',
    ],
    [
      'D-BATTLE',
      { battle: { mode: 'D-BATTLE', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } } },
      {},
      'D-BATTLE',
      'lr2',
      'light',
    ],
    [
      'SP TO DP',
      { battle: { mode: 'SP-TO-DP', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } } },
      {},
      'SP-TO-DP',
      'lr2',
      'light',
    ],
    ['LR2 EXTRA MODE', { lr2Extra: { level: 0, tempo: 1 } }, {}, 'lr2-extra-mode', 'lr2', 'light'],
    ['SPIRAL', { randomLane: { p1: 'SPIRAL' } }, {}, 'SPIRAL', 'beatoraja', 'light'],
    ['H-RANDOM', { randomLane: { p1: 'H-RANDOM' } }, {}, 'H-RANDOM', 'beatoraja', 'light'],
    ['ALL-SCR', { randomLane: { p1: 'ALL-SCR' } }, {}, 'ALL-SCR', 'beatoraja', 'light'],
    ['RANDOM-EX', { randomLane: { p1: 'RANDOM-EX' } }, {}, 'RANDOM-EX', 'beatoraja', 'light'],
    [
      'S-RANDOM-EX on 2P',
      { randomLane: { p2: 'S-RANDOM-EX' } },
      { notes: [note('11'), note('21')] },
      'S-RANDOM-EX',
      'beatoraja',
      'light',
    ],
    ['RANDOM_PLAYABLE', { randomLane: { p1: 'RANDOM_PLAYABLE' } }, {}, 'RANDOM_PLAYABLE', 'beatoraja', 'light'],
    ['S_RANDOM_PLAYABLE', { randomLane: { p1: 'S_RANDOM_PLAYABLE' } }, {}, 'S_RANDOM_PLAYABLE', 'beatoraja', 'light'],
    [
      'beatoraja BATTLE',
      {
        battle: { mode: 'BATTLE', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } },
        rules: createReplayRules('beatoraja'),
      },
      {},
      'BATTLE',
      'beatoraja',
      'light',
    ],
    [
      'AC BATTLE',
      {
        battle: { mode: 'BATTLE', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } },
        rules: createReplayRules('dx'),
      },
      {},
      'BATTLE',
      'dx',
      'no-save',
    ],
    // A source-qualified BATTLE is classified by its own source, whatever the judge rules (ADR 0019).
    [
      'AC BATTLE under LR2 rules',
      {
        battle: { mode: 'dx:BATTLE', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } },
        rules: createReplayRules('lr2'),
      },
      {},
      'BATTLE',
      'dx',
      'no-save',
    ],
    [
      'beatoraja BATTLE under AC rules',
      {
        battle: { mode: 'beatoraja:BATTLE', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } },
        rules: createReplayRules('dx'),
      },
      {},
      'BATTLE',
      'beatoraja',
      'light',
    ],
    ['PC ANY KEY', { anyKey: true, rules: createReplayRules('dx') }, {}, 'any-key', 'dx', 'no-save'],
    ['PC ANY KEY under LR2 rules', { anyKey: true, rules: createReplayRules('lr2') }, {}, 'any-key', 'dx', 'no-save'],
    [
      'BATTLE AS',
      { battle: { mode: 'BATTLE-AS', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } } },
      {},
      'BATTLE-AS',
      'beatoraja',
      'assist',
    ],
    [
      '7 TO 9',
      { sevenToNine: { pattern: 1, type: 0, thresholdBPM: 120, applied: true } },
      {},
      'seven-to-nine',
      'beatoraja',
      'light',
    ],
    [
      'BPM GUIDE on a BPM-changing chart',
      { view: { bpmGuide: true } },
      { bpmRange: { min: 120, max: 180 } },
      'bpm-guide',
      'beatoraja',
      'light',
    ],
    [
      'mine REMOVE that removed mines',
      { mines: { modifier: 'REMOVE', removed: 3 } },
      {},
      'mine-remove',
      'beatoraja',
      'light',
    ],
    [
      'scroll REMOVE that changed the chart',
      { scroll: { modifier: 'REMOVE', changed: true } },
      {},
      'scroll-remove',
      'beatoraja',
      'light',
    ],
    [
      'LEGACY NOTE that converted charge notes',
      { longNotes: { modifier: 'LEGACY' } },
      { notes: [note('11', { tailRemoved: true })] },
      'long-note:LEGACY',
      'dx',
      'light',
    ],
    [
      'LN REMOVE that removed notes',
      { longNotes: { modifier: 'REMOVE' } },
      { notes: [note('11', { tailRemoved: true })] },
      'long-note:REMOVE',
      'beatoraja',
      'assist',
    ],
    [
      'ADD CN that added charge notes',
      { longNotes: { modifier: 'ADD_CN', rate: 1 } },
      { notes: [note('11', { type: 'long', generatedLongNote: true, lnMode: 2 })] },
      'long-note:ADD_CN',
      'beatoraja',
      'assist',
    ],
    [
      'EXTRA notes that converted notes',
      { extraNotes: { depth: 1, scratch: false, changed: true } },
      {},
      'extra-notes',
      'beatoraja',
      'assist',
    ],
    [
      'CUSTOM JUDGE over 100 %',
      { customJudge: DEFAULT_BEATORAJA_CUSTOM_JUDGE },
      {},
      'custom-judge',
      'beatoraja',
      'assist',
    ],
    [
      'the debug judge-window override',
      { judgeWindowOverrideMs: 200 },
      {},
      'judge-window-override',
      'be-music',
      'assist',
    ],
  ])('classifies %s', (_name, play, chart, option, source, assistClass) => {
    expect(classifyReplayAssists(replay(play, chart))).toContainEqual(
      expect.objectContaining({ option, source, assistClass }),
    );
  });

  test("marks LR2's separate-lamp modes with their slot", () => {
    expect(
      classifyReplayAssists(
        replay({ battle: { mode: 'D-BATTLE', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } } }),
      )[0]?.lr2Slot,
    ).toBe('d-battle');
    expect(
      classifyReplayAssists(
        replay({ battle: { mode: 'SP-TO-DP', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } } }),
      )[0]?.lr2Slot,
    ).toBe('sp-to-dp');
    expect(classifyReplayAssists(replay({ lr2Extra: { level: 0, tempo: 1 } }))[0]?.lr2Slot).toBe('extra');
  });

  test("classifies beatoraja's chart-dependent options only when they changed the chart", () => {
    // BPM GUIDE on a chart without BPM changes, or without the recorded BPM range.
    expect(classOf({ view: { bpmGuide: true } }, { bpmRange: { min: 150, max: 150 } })).toBe('none');
    expect(classOf({ view: { bpmGuide: true } })).toBe('none');
    // REMOVE with nothing to remove.
    expect(classOf({ mines: { modifier: 'REMOVE', removed: 0 } })).toBe('none');
    expect(classOf({ scroll: { modifier: 'REMOVE', changed: false } })).toBe('none');
    expect(classOf({ longNotes: { modifier: 'REMOVE' } })).toBe('none');
    // LEGACY NOTE on a chart without charge notes.
    expect(classOf({ longNotes: { modifier: 'LEGACY' } })).toBe('none');
    // Additions that set no assist flag in beatoraja: mines, scroll changes, plain LN.
    expect(classOf({ mines: { modifier: 'ADD_RANDOM' } })).toBe('none');
    expect(classOf({ scroll: { modifier: 'ADD', section: 4, rate: 0.5, timeline: [] } })).toBe('none');
    expect(
      classOf(
        { longNotes: { modifier: 'ADD_ALL', rate: 1 } },
        { notes: [note('11', { type: 'long', generatedLongNote: true, lnMode: 1 })] },
      ),
    ).toBe('none');
    expect(classOf({ extraNotes: { depth: 2, scratch: false, changed: false } })).toBe('none');
    // CUSTOM JUDGE that only narrows the windows.
    expect(
      classOf({
        customJudge: {
          keyPerfectGreat: 100,
          keyGreat: 50,
          keyGood: 100,
          scratchPerfectGreat: 100,
          scratchGreat: 100,
          scratchGood: 100,
          longNoteMargin: 100,
        },
      }),
    ).toBe('none');
    // beatoraja's visual CONSTANT is not LR2's HS-FIX CONSTANT.
    expect(classOf({ options: { visualConstant: true } })).toBe('none');
  });

  test("a chart-forced arrangement is not the player's lane assist (#844)", () => {
    const forced = { chartPlayOptions: { version: 0 as const, options: { random: 'RANDOM+' as const } } };
    expect(classOf({ randomLane: { p1: 'RANDOM-EX', p2: 'RANDOM-EX' } })).toBe('light');
    expect(classOf({ randomLane: { p1: 'RANDOM-EX', p2: 'RANDOM-EX' } }, forced)).toBe('none');
    // Other assists of the player still count.
    expect(classOf({ randomLane: { p1: 'RANDOM-EX' }, autoScratch: { p1: true, p2: true } }, forced)).toBe('light');
    // nanasigroove's RANDOM+, as a chart RANDOM+ is recorded since #1244, is no LR2 or beatoraja assist.
    expect(classOf({ randomLane: { p1: 'RANDOM+', p2: 'RANDOM+' } }, forced)).toBe('none');
    expect(classOf({ randomLane: { p1: 'RANDOM+' } })).toBe('none');
  });

  test("the player's NOTES COPY keeps no record, while the chart's COPY and the player's other choices are no assist (#1243)", () => {
    expect(classifyReplayAssists(replay({ playerChartPlayOptions: { notes: 'COPY' } }))).toEqual([
      { option: 'nanasi-notes:COPY', source: 'be-music', assistClass: 'no-save' },
    ]);
    expect(classOf({ playerChartPlayOptions: { notes: 'DBLCOPY' } })).toBe('no-save');
    expect(classOf({ playerChartPlayOptions: { notes: 'DOUBLE', judge: 'GREAT2BAD', hellJudge: true } })).toBe('none');
    // A chart that forces COPY keeps the record of the double-play chart it makes.
    expect(classOf({}, { chartPlayOptions: { version: 0, options: { notes: 'COPY' } } })).toBe('none');
  });

  test('a play on single-source input (touch, a controller button) is no assist, whatever the BSS rule it played (#1181)', () => {
    // The lenient BSS rule is an input capability adaptation (ADR 0040): it sets no assist class and keeps the record.
    const inputSources = [
      { id: 0, kind: 'button' as const, device: 'touch' as const, label: 'scratch' },
      { id: 1, kind: 'button' as const, device: 'controller' as const, label: 'b8' },
    ];
    expect(classifyReplayAssists(replay({ inputSources }))).toEqual([]);
    expect(resolveReplayRecordPolicy(replay({ inputSources }))).toMatchObject({
      keepsRecord: true,
      scoreboard: 'main',
    });
  });

  test('counts the 2P AUTO SCRATCH only on a chart with a 2P side', () => {
    expect(classOf({ autoScratch: { p1: false, p2: true } })).toBe('none');
    expect(classOf({ autoScratch: { p1: false, p2: true } }, { notes: [note('11'), note('26')] })).toBe('light');
    const doublePlay = { laneMode: '14 KEY DP', notes: [note('11'), note('26')] };
    expect(classOf({ autoScratch: { p1: false, p2: true } }, doublePlay)).toBe('light');
  });

  test.each([
    ['9 KEY, whose keys 6..9 are on the 2P bank', '9 KEY (PMS-STD)', ['15', '22', '25']],
    ['a generic keyboard past 35 keys', '40 KEY GENERIC', ['11', '21']],
    ['a foot pedal chart with its pedal on 26', 'FOOTPEDAL', ['11', '16', '26']],
  ])('takes no 2P option for an assist on %s', (_, laneMode, channels) => {
    const chart = { laneMode, notes: channels.map((channel) => note(channel)) };
    expect(classOf({ autoScratch: { p1: false, p2: true } }, chart)).toBe('none');
    expect(classOf({ randomLane: { p2: 'H-RANDOM' }, rules: createReplayRules('beatoraja') }, chart)).toBe('none');
  });
});

describe('resolveAssistClass', () => {
  test('takes the highest class of the options', () => {
    expect(ASSIST_CLASSES).toEqual(['none', 'light', 'assist', 'no-save']);
    expect(resolveAssistClass([])).toBe('none');
    expect(classOf({ randomLane: { p1: 'H-RANDOM' }, judgeWindowOverrideMs: 100 })).toBe('assist');
    expect(
      classOf({
        battle: { mode: 'BATTLE', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } },
        rules: createReplayRules('dx'),
        customJudge: DEFAULT_BEATORAJA_CUSTOM_JUDGE,
      }),
    ).toBe('no-save');
    expect(resolveAssistClass([{ assistClass: 'none' }, { assistClass: 'light' }])).toBe('light');
  });
});

const light: AssistFinding = { option: 'H-RANDOM', source: 'beatoraja', assistClass: 'light' };
const assist: AssistFinding = { option: 'custom-judge', source: 'beatoraja', assistClass: 'assist' };
const noSave: AssistFinding = { option: 'BATTLE', source: 'dx', assistClass: 'no-save' };
const autoScratch: AssistFinding = { option: 'auto-scratch', source: 'lr2', assistClass: 'light' };
const dBattle: AssistFinding = { option: 'D-BATTLE', source: 'lr2', assistClass: 'light', lr2Slot: 'd-battle' };
const scatter: AssistFinding = { option: 'SCATTER', source: 'lr2', assistClass: 'light' };

describe('resolveRecordPolicy', () => {
  test.each<RulesetId>(['lr2', 'beatoraja', 'dx', 'plugout'])('keeps an unassisted play whole under %s', (ruleset) => {
    expect(resolveRecordPolicy([], ruleset)).toEqual({
      ruleset,
      assistClass: 'none',
      keepsRecord: true,
      updatesScore: true,
      recordSlot: 'main',
      keepsCourseRecord: true,
      scoreboard: 'main',
      keepsReplay: true,
    });
  });

  test.each<RulesetId>(['lr2', 'beatoraja', 'dx', 'plugout'])(
    'keeps nothing from a no-save play under %s',
    (ruleset) => {
      expect(resolveRecordPolicy([light, noSave], ruleset)).toMatchObject({
        assistClass: 'no-save',
        keepsRecord: false,
        updatesScore: false,
        keepsCourseRecord: false,
        scoreboard: 'unranked',
        keepsReplay: true,
      });
    },
  );

  // Each ruleset's consequence of an assisted play: lamp only, the lamp limited by that ruleset's rule.
  test.each<[RulesetId, AssistFinding[], object]>([
    ['lr2', [light], { lamp: { rule: 'cap', lamp: 'EASY' } }],
    ['lr2', [assist], { lamp: { rule: 'cap', lamp: 'EASY' } }],
    ['beatoraja', [light], { lamp: { rule: 'replace', lamp: 'LIGHT_ASSIST_EASY' } }],
    ['beatoraja', [light, assist], { lamp: { rule: 'replace', lamp: 'ASSIST_EASY' } }],
    ['dx', [light], { lamp: { rule: 'replace', lamp: 'ASSIST_EASY' } }],
    ['dx', [assist], { lamp: { rule: 'replace', lamp: 'ASSIST_EASY' } }],
  ])('limits an assisted play under %s', (ruleset, findings, expected) => {
    expect(resolveRecordPolicy(findings, ruleset)).toMatchObject({
      ...expected,
      keepsRecord: true,
      updatesScore: false,
      recordSlot: 'main',
      keepsCourseRecord: false,
      scoreboard: 'assisted',
    });
  });

  test("keeps LR2's separate-lamp modes in their own slot, capped at EASY only with another assist", () => {
    expect(resolveRecordPolicy([dBattle], 'lr2')).toMatchObject({ recordSlot: 'd-battle', updatesScore: false });
    expect(resolveRecordPolicy([dBattle], 'lr2').lamp).toBeUndefined();
    // LR2's isForceEasy exempts AUTO SCRATCH on D-BATTLE, not SCATTER.
    expect(resolveRecordPolicy([dBattle, autoScratch], 'lr2').lamp).toBeUndefined();
    expect(resolveRecordPolicy([dBattle, scatter], 'lr2').lamp).toEqual({ rule: 'cap', lamp: 'EASY' });
    // Other rulesets have no separate lamp: the mode is a light assist there.
    expect(resolveRecordPolicy([dBattle], 'beatoraja')).toMatchObject({
      recordSlot: 'main',
      lamp: { rule: 'replace', lamp: 'LIGHT_ASSIST_EASY' },
    });
  });

  test('reads a cross-source play by the option source for the class and the ruleset for the consequence', () => {
    // beatoraja's H-RANDOM under LR2 rules: light, so LR2 caps the lamp at EASY.
    const play = replay({ randomLane: { p1: 'H-RANDOM' }, rules: createReplayRules('lr2') });
    expect(resolveReplayRecordPolicy(play).lamp).toEqual({ rule: 'cap', lamp: 'EASY' });
    expect(resolveReplayRecordPolicy(play, 'beatoraja').lamp).toEqual({ rule: 'replace', lamp: 'LIGHT_ASSIST_EASY' });
    expect(resolveReplayRecordPolicy(play, 'dx').lamp).toEqual({ rule: 'replace', lamp: 'ASSIST_EASY' });
  });
});

describe('applyRecordPolicyLamp', () => {
  test('caps or replaces a clear and leaves a failed play alone', () => {
    const cap = { lamp: { rule: 'cap', lamp: 'EASY' } } as const;
    const replace = { lamp: { rule: 'replace', lamp: 'LIGHT_ASSIST_EASY' } } as const;
    expect(applyRecordPolicyLamp('FULL_COMBO', cap)).toBe('EASY');
    expect(applyRecordPolicyLamp('HARD', cap)).toBe('EASY');
    expect(applyRecordPolicyLamp('EASY', cap)).toBe('EASY');
    expect(applyRecordPolicyLamp('ASSIST_EASY', cap)).toBe('ASSIST_EASY');
    expect(applyRecordPolicyLamp('FAILED', cap)).toBe('FAILED');
    expect(applyRecordPolicyLamp('MAX', replace)).toBe('LIGHT_ASSIST_EASY');
    expect(applyRecordPolicyLamp('EASY', replace)).toBe('LIGHT_ASSIST_EASY');
    expect(applyRecordPolicyLamp('FAILED', replace)).toBe('FAILED');
    expect(applyRecordPolicyLamp('NO_PLAY', replace)).toBe('NO_PLAY');
    expect(applyRecordPolicyLamp('HARD', {})).toBe('HARD');
  });
});

test.each(['MIRROR', 'RANDOM', 'lr2:S-RANDOM', 'SCATTER', 'lr2:CONVERGE'] as const)(
  'LR2 scratch inclusion keeps the record policy of %s',
  (mode) => {
    const play = { judgeRuleset: 'lr2' as const, randomLane: { p1: mode } };
    expect(resolveReplayRecordPolicy(replay({ ...play, options: { lr2RandomScratch1P: true } }))).toEqual(
      resolveReplayRecordPolicy(replay(play)),
    );
  },
);
