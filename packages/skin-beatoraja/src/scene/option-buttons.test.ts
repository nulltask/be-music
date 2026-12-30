import type { PlayOptions } from '@be-music/player-scene-model';
import { describe, expect, test } from 'vite-plus/test';
import {
  beatorajaNoteVisibilityLabel,
  resolveBeatorajaOptionButton,
  resolveBeatorajaPlayOptionIndex,
} from './option-buttons.ts';

describe('beatoraja option buttons', () => {
  test('optiondp (54) steps OFF, FLIP, BATTLE and BATTLE AS, Shift stepping back', () => {
    expect(resolveBeatorajaOptionButton(54, { battleMode: 'OFF', dpFlip: false }, false)).toEqual({
      battleMode: 'OFF',
      dpFlip: true,
    });
    // The button steps beatoraja's own BATTLE (ADR 0019).
    expect(resolveBeatorajaOptionButton(54, { battleMode: 'OFF', dpFlip: true }, false)).toEqual({
      battleMode: 'beatoraja:BATTLE',
      dpFlip: false,
    });
    expect(resolveBeatorajaOptionButton(54, { battleMode: 'BATTLE-AS' }, false)).toEqual({
      battleMode: 'OFF',
      dpFlip: false,
    });
    expect(resolveBeatorajaOptionButton(54, { battleMode: 'OFF' }, true)).toEqual({
      battleMode: 'BATTLE-AS',
      dpFlip: false,
    });
    expect(resolveBeatorajaPlayOptionIndex(54, { battleMode: 'BATTLE' })).toBe(2);
    // Any source's one-player BATTLE shows on the BATTLE slot.
    expect(resolveBeatorajaPlayOptionIndex(54, { battleMode: 'dx:BATTLE' })).toBe(2);
    expect(resolveBeatorajaOptionButton(54, { battleMode: 'dx:BATTLE' }, false)).toEqual({
      battleMode: 'BATTLE-AS',
      dpFlip: false,
    });
    expect(resolveBeatorajaPlayOptionIndex(54, { dpFlip: true })).toBe(1);
    // An LR2 battle mode is no doubleoption.
    expect(resolveBeatorajaPlayOptionIndex(54, { battleMode: 'TWO-PLAYER' })).toBe(0);
  });

  test('extranotedepth (350) steps 0-3 modulo 4, as beatoraja does over its 0-100 config', () => {
    expect(resolveBeatorajaOptionButton(350, { extraNoteDepth: 3 }, false)).toEqual({ extraNoteDepth: 0 });
    expect(resolveBeatorajaOptionButton(350, { extraNoteDepth: 0 }, true)).toEqual({ extraNoteDepth: 3 });
    expect(resolveBeatorajaOptionButton(350, { extraNoteDepth: 50 }, false)).toEqual({ extraNoteDepth: 3 });
    expect(resolveBeatorajaPlayOptionIndex(350, { extraNoteDepth: 2 })).toBe(2);
  });

  test('steps each option in beatoraja’s numbering, which its label image follows', () => {
    expect(resolveBeatorajaOptionButton(308, { longNoteMode: 'HCN' }, false)).toEqual({ longNoteMode: 'LN' });
    expect(resolveBeatorajaOptionButton(75, { judgeTimingAutoAdjust: 'OFF' }, false)).toEqual({
      judgeTimingAutoAdjust: 'BEATORAJA',
    });
    // beatoraja's switch reads LR2's modes as off, and turns them off.
    expect(resolveBeatorajaPlayOptionIndex(75, { judgeTimingAutoAdjust: 'LR2-SILENT' })).toBe(0);
    expect(resolveBeatorajaOptionButton(75, { judgeTimingAutoAdjust: 'LR2-ON' }, false)).toEqual({
      judgeTimingAutoAdjust: 'OFF',
    });
    expect(resolveBeatorajaOptionButton(78, { gaugeAutoShift: 'NONE' }, true)).toEqual({
      gaugeAutoShift: 'SELECT_TO_UNDER',
    });
    expect(resolveBeatorajaOptionButton(353, { longNoteModifier: 'OFF' }, false)).toEqual({
      longNoteModifier: 'REMOVE',
    });
    expect(resolveBeatorajaOptionButton(361, {}, false)).toEqual({ sevenToNineType: 1 });
    expect(resolveBeatorajaPlayOptionIndex(340, { judgeAlgorithm: 'lowest' })).toBe(2);
    expect(resolveBeatorajaPlayOptionIndex(341, { bottomShiftableGauge: 'GROOVE' })).toBe(2);
    expect(resolveBeatorajaPlayOptionIndex(351, { mineModifier: 'ADD_BLANK' })).toBe(4);
    expect(resolveBeatorajaPlayOptionIndex(352, {})).toBe(0);
    expect(resolveBeatorajaPlayOptionIndex(360, { sevenToNinePattern: 6 })).toBe(6);
    // AC LEGACY NOTE has no beatoraja index.
    expect(resolveBeatorajaPlayOptionIndex(353, { longNoteModifier: 'LEGACY' })).toBe(0);
    expect(resolveBeatorajaOptionButton(315, {}, false)).toBeUndefined();
    expect(resolveBeatorajaPlayOptionIndex(315, {})).toBeUndefined();
  });

  test('option1p / option2p (42 / 43) step the lane options in beatoraja Random.OPTION_GENERAL order outside PMS', () => {
    const order = [
      'OFF',
      'MIRROR',
      'RANDOM',
      'R-RANDOM',
      'beatoraja:S-RANDOM',
      'SPIRAL',
      'H-RANDOM',
      'ALL-SCR',
      'RANDOM-EX',
      'S-RANDOM-EX',
    ];
    for (const [act, key] of [
      [42, 'random1P'],
      [43, 'random2P'],
    ] as const) {
      const seen: unknown[] = [];
      let options: Partial<PlayOptions> = {};
      for (let i = 0; i < order.length; i += 1) {
        options = resolveBeatorajaOptionButton(act, options, false)!;
        seen.push(options[key]);
      }
      expect(seen).toEqual([...order.slice(1), 'OFF']);
      expect(resolveBeatorajaOptionButton(act, { [key]: 'OFF' }, true)).toEqual({ [key]: 'S-RANDOM-EX' });
      expect(resolveBeatorajaOptionButton(act, { [key]: 'S-RANDOM-EX' }, false, { pms: false })).toEqual({
        [key]: 'OFF',
      });
    }
  });

  test('option1p / option2p (42 / 43) step the lane options in beatoraja Random.OPTION_PMS order in PMS', () => {
    const order = [
      'OFF',
      'MIRROR',
      'RANDOM',
      'R-RANDOM',
      'beatoraja:S-RANDOM',
      'SPIRAL',
      'H-RANDOM',
      'beatoraja:CONVERGE',
      'RANDOM_PLAYABLE',
      'S_RANDOM_PLAYABLE',
    ];
    const seen: unknown[] = [];
    let options: Partial<PlayOptions> = { random2P: 'OFF' };
    for (let i = 0; i < order.length; i += 1) {
      options = resolveBeatorajaOptionButton(43, options, false, { pms: true })!;
      seen.push(options.random2P);
    }
    expect(seen).toEqual([...order.slice(1), 'OFF']);
    expect(resolveBeatorajaOptionButton(42, { random1P: 'OFF' }, true, { pms: true })).toEqual({
      random1P: 'S_RANDOM_PLAYABLE',
    });
  });

  test('a lane option of the other play mode steps on from its slot, as beatoraja keeps the slot', () => {
    // ALL-SCR and CONVERGE share slot 7.
    expect(resolveBeatorajaOptionButton(42, { random1P: 'ALL-SCR' }, false, { pms: true })).toEqual({
      random1P: 'RANDOM_PLAYABLE',
    });
    expect(resolveBeatorajaOptionButton(42, { random1P: 'CONVERGE' }, true)).toEqual({ random1P: 'H-RANDOM' });
    // Another source's S-RANDOM keeps the S-RANDOM slot and steps on to beatoraja's own options (ADR 0019).
    expect(resolveBeatorajaPlayOptionIndex(42, { random1P: 'lr2:S-RANDOM' })).toBe(4);
    expect(resolveBeatorajaOptionButton(42, { random1P: 'lr2:S-RANDOM' }, true)).toEqual({ random1P: 'R-RANDOM' });
    expect(resolveBeatorajaOptionButton(42, { random1P: 'lr2:CONVERGE' }, false, { pms: true })).toEqual({
      random1P: 'RANDOM_PLAYABLE',
    });
    // An option beatoraja does not offer reads as slot 0 (OFF).
    expect(resolveBeatorajaOptionButton(42, { random1P: 'SCATTER' }, false)).toEqual({ random1P: 'MIRROR' });
  });

  test('gauge1p / gauge2p (40 / 41) step the six gauges beatoraja selects', () => {
    const order = ['EASY', 'GROOVE', 'HARD', 'beatoraja:EX-HARD', 'beatoraja:DEATH', 'beatoraja:ASSIST-EASY'];
    const seen: unknown[] = [];
    let options: Partial<PlayOptions> = { gauge1P: 'beatoraja:ASSIST-EASY' };
    for (let i = 0; i < order.length; i += 1) {
      options = resolveBeatorajaOptionButton(40, options, false)!;
      seen.push(options.gauge1P);
      expect(resolveBeatorajaPlayOptionIndex(40, options)).toBe((i + 1) % order.length);
    }
    expect(seen).toEqual(order);
    expect(resolveBeatorajaOptionButton(41, { gauge2P: 'HARD' }, true)).toEqual({ gauge2P: 'GROOVE' });
    // A gauge beatoraja does not have steps on from the nearest one.
    expect(resolveBeatorajaOptionButton(40, { gauge1P: 'lr2:P-ATTACK' }, false)).toEqual({
      gauge1P: 'beatoraja:EX-HARD',
    });
    // Without a pick the label shows NORMAL, beatoraja's third gauge.
    expect(resolveBeatorajaPlayOptionIndex(40, {})).toBe(2);
  });

  test('hsfix (55) steps the five references; CONSTANT scrolls from the main BPM', () => {
    const steps = ['OFF', 'STARTBPM', 'MAXBPM', 'AVERAGE', 'MINBPM'] as const;
    for (const [index, hsFix] of steps.entries()) {
      expect(resolveBeatorajaOptionButton(55, { hsFix }, false)).toEqual({ hsFix: steps[(index + 1) % steps.length] });
    }
    expect(resolveBeatorajaOptionButton(55, { hsFix: 'CONSTANT' }, false)).toEqual({ hsFix: 'MINBPM' });
  });

  test('bga (72), guidese (343) and constant (400) step their switches', () => {
    expect(resolveBeatorajaOptionButton(72, { bga: 'ON' }, false)).toEqual({ bga: 'AUTOPLAY_ONLY' });
    expect(resolveBeatorajaPlayOptionIndex(72, { bga: 'OFF' })).toBe(2);
    expect(resolveBeatorajaOptionButton(343, { guideSE: false }, false)).toEqual({ guideSE: true });
    expect(resolveBeatorajaOptionButton(400, { visualConstant: true }, false)).toEqual({ visualConstant: false });
    expect(resolveBeatorajaPlayOptionIndex(400, { visualConstant: true })).toBe(1);
  });

  test('lanecover, lift and hidden (330-332) each switch their own cover and keep the others', () => {
    const off: Partial<PlayOptions> = { laneCover: false, hiddenSudden1P: 'OFF', hiddenSudden2P: 'OFF' };
    const index = (options: Partial<PlayOptions>): (number | undefined)[] =>
      [330, 331, 332].map((ref) => resolveBeatorajaPlayOptionIndex(ref, options));
    expect(index(off)).toEqual([0, 0, 0]);
    const sudden = { ...off, ...resolveBeatorajaOptionButton(330, off, false) };
    expect(index(sudden)).toEqual([1, 0, 0]);
    const both = { ...sudden, ...resolveBeatorajaOptionButton(332, sudden, false) };
    expect(both).toMatchObject({ laneCover: true, hiddenSudden1P: 'HID+SUD', hiddenSudden2P: 'HID+SUD' });
    expect(index(both)).toEqual([1, 0, 1]);
    const lifted = { ...both, ...resolveBeatorajaOptionButton(331, both, false) };
    expect(index(lifted)).toEqual([1, 1, 1]);
    const hiddenOnly = { ...lifted, ...resolveBeatorajaOptionButton(330, lifted, false) };
    expect(index(hiddenOnly)).toEqual([0, 1, 1]);
    expect(index({ ...hiddenOnly, ...resolveBeatorajaOptionButton(332, hiddenOnly, false) })).toEqual([0, 1, 0]);
  });

  test('301-307 label the assist options, which beatoraja has no button for', () => {
    expect(
      resolveBeatorajaPlayOptionIndex(301, { customJudge: true }) === 1 &&
        resolveBeatorajaPlayOptionIndex(303, { showJudgeArea: true }) === 1 &&
        resolveBeatorajaPlayOptionIndex(305, { markProcessedNotes: true }) === 1 &&
        resolveBeatorajaPlayOptionIndex(306, { bpmGuide: true }) === 1,
    ).toBe(true);
    // The old CONSTANT, LEGACY NOTE and NO MINE assists are now modes of 352, 353 and 351.
    expect(resolveBeatorajaPlayOptionIndex(302, { scrollModifier: 'REMOVE' })).toBe(1);
    expect(resolveBeatorajaPlayOptionIndex(302, { scrollModifier: 'ADD' })).toBe(0);
    expect(resolveBeatorajaPlayOptionIndex(304, { longNoteModifier: 'REMOVE' })).toBe(1);
    expect(resolveBeatorajaPlayOptionIndex(307, { mineModifier: 'REMOVE' })).toBe(1);
    for (let act = 301; act <= 307; act += 1) expect(resolveBeatorajaOptionButton(act, {}, false)).toBeUndefined();
  });

  test('keymode_convert (355) steps OFF, 7 to 9, DOUBLE MIRROR and BATTLE, one at a time', () => {
    let options: Partial<PlayOptions> = { battleMode: 'OFF', sevenToNinePattern: 0 };
    const seen: unknown[] = [];
    for (let step = 0; step < 4; step += 1) {
      options = { ...options, ...resolveBeatorajaOptionButton(355, options, false) };
      seen.push([resolveBeatorajaPlayOptionIndex(355, options), options.battleMode, options.sevenToNinePattern]);
    }
    expect(seen).toEqual([
      [1, 'OFF', 1],
      [2, 'beatoraja:BATTLE', 0],
      [3, 'TWO-PLAYER', 0],
      [0, 'OFF', 0],
    ]);
    expect(resolveBeatorajaOptionButton(355, { battleMode: 'OFF' }, true)).toEqual({ battleMode: 'TWO-PLAYER' });
    // LR2's own battle modes are no conversion of beatoraja's.
    expect(resolveBeatorajaPlayOptionIndex(355, { battleMode: 'SP-TO-DP' })).toBe(0);
  });

  test('battle (56) switches two-player play, over any other conversion', () => {
    expect(resolveBeatorajaOptionButton(56, { battleMode: 'OFF', sevenToNinePattern: 3 }, false)).toEqual({
      battleMode: 'TWO-PLAYER',
      sevenToNinePattern: 0,
    });
    expect(resolveBeatorajaOptionButton(56, { battleMode: 'TWO-PLAYER' }, false)).toEqual({ battleMode: 'OFF' });
    expect(resolveBeatorajaPlayOptionIndex(56, { battleMode: 'TWO-PLAYER' })).toBe(1);
    expect(resolveBeatorajaPlayOptionIndex(56, { battleMode: 'beatoraja:BATTLE' })).toBe(0);
    // `doubleoption` leaves two-player play alone: only DOUBLE MIRROR takes its place, and that of 7 to 9.
    expect(resolveBeatorajaOptionButton(54, { battleMode: 'TWO-PLAYER' }, false)).toEqual({ dpFlip: true });
    expect(resolveBeatorajaOptionButton(54, { battleMode: 'OFF', dpFlip: true, sevenToNinePattern: 2 }, false)).toEqual(
      { battleMode: 'beatoraja:BATTLE', dpFlip: false, sevenToNinePattern: 0 },
    );
  });

  test('356 switches the scratch of the DOUBLE MIRROR to AUTO, and nothing while it is off', () => {
    expect(resolveBeatorajaOptionButton(356, { battleMode: 'beatoraja:BATTLE' }, false)).toEqual({
      battleMode: 'BATTLE-AS',
    });
    expect(resolveBeatorajaOptionButton(356, { battleMode: 'BATTLE-AS' }, false)).toEqual({
      battleMode: 'beatoraja:BATTLE',
    });
    expect(resolveBeatorajaOptionButton(356, { battleMode: 'OFF' }, false)).toEqual({});
    expect(resolveBeatorajaPlayOptionIndex(356, { battleMode: 'BATTLE-AS' })).toBe(1);
  });

  test('seventonine_pattern (360) steps off and the six patterns, turning the other conversions off', () => {
    expect(resolveBeatorajaOptionButton(360, { battleMode: 'OFF', sevenToNinePattern: 1 }, false)).toEqual({
      sevenToNinePattern: 2,
    });
    expect(resolveBeatorajaOptionButton(360, { battleMode: 'BATTLE-AS' }, true)).toEqual({
      battleMode: 'OFF',
      sevenToNinePattern: 6,
    });
    expect(resolveBeatorajaOptionButton(360, { sevenToNinePattern: 6 }, false)).toEqual({ sevenToNinePattern: 0 });
    expect(resolveBeatorajaPlayOptionIndex(360, { sevenToNinePattern: 4 })).toBe(4);
  });

  test("note_visibility (50 / 51) steps a side's HIDDEN / SUDDEN mode, off while the lane cover is", () => {
    const options: Partial<PlayOptions> = { laneCover: true, hiddenSudden1P: 'HIDDEN', hiddenSudden2P: 'HID+SUD' };
    expect([50, 51].map((ref) => resolveBeatorajaPlayOptionIndex(ref, options))).toEqual([1, 3]);
    expect(resolveBeatorajaOptionButton(50, options, false)).toEqual({ hiddenSudden1P: 'SUDDEN' });
    expect(resolveBeatorajaOptionButton(51, options, false)).toEqual({ hiddenSudden2P: 'OFF' });
    const off: Partial<PlayOptions> = { ...options, laneCover: false };
    expect([50, 51].map((ref) => resolveBeatorajaPlayOptionIndex(ref, off))).toEqual([0, 0]);
    // Switching one side on leaves the other as it showed: off.
    expect(resolveBeatorajaOptionButton(51, off, false)).toEqual({
      laneCover: true,
      hiddenSudden1P: 'OFF',
      hiddenSudden2P: 'HIDDEN',
    });
    expect(beatorajaNoteVisibilityLabel(options, '2P')).toBe('HIDDEN+SUDDEN');
    expect(beatorajaNoteVisibilityLabel(off, '2P')).toBe('OFF');
  });

  test('the lane option labels (42 / 43) show the option slot', () => {
    expect(resolveBeatorajaPlayOptionIndex(42, {})).toBe(0);
    expect(resolveBeatorajaPlayOptionIndex(42, { random1P: 'R-RANDOM' })).toBe(3);
    expect(resolveBeatorajaPlayOptionIndex(42, { random1P: 'S-RANDOM-EX' })).toBe(9);
    expect(resolveBeatorajaPlayOptionIndex(43, { random2P: 'CONVERGE' })).toBe(7);
    expect(resolveBeatorajaPlayOptionIndex(43, { random2P: 'S_RANDOM_PLAYABLE' })).toBe(9);
    expect(resolveBeatorajaPlayOptionIndex(43, { random1P: 'MIRROR', random2P: 'SPIRAL' })).toBe(5);
    expect(resolveBeatorajaPlayOptionIndex(42, { random1P: 'SYNCHRONIZE-RANDOM' })).toBe(0);
  });
});
