import { createEmptyJSON } from '@be-music/chart-source';
import { BEATORAJA_BUTTON } from '@be-music/skin-beatoraja';
import { describe, expect, test } from 'vite-plus/test';
import { chartOwnLongNoteMode } from '../../chart/beatoraja/bmz-chart.ts';
import { isGaugeRef, resolveBeatorajaOptionRef } from './option-refs.ts';

describe('beatoraja option images on the decide, play and result screens', () => {
  test("shows the chart's own LN mode, else the player's LN MODE", () => {
    const undefinedMode = createEmptyJSON('bms');
    const charge = createEmptyJSON('bms');
    charge.metadata.lnMode = 2;
    expect(chartOwnLongNoteMode(undefinedMode)).toBeUndefined();
    expect(chartOwnLongNoteMode(charge)).toBe(2);
    const bmson = createEmptyJSON('bmson');
    expect(chartOwnLongNoteMode(bmson)).toBeUndefined();
    bmson.metadata.lnMode = 3;
    expect(chartOwnLongNoteMode(bmson)).toBe(3);
    const playOptions = { longNoteMode: 'HCN' as const };
    expect(resolveBeatorajaOptionRef(BEATORAJA_BUTTON.LNMODE, { chart: charge, playOptions })).toBe(1);
    expect(resolveBeatorajaOptionRef(BEATORAJA_BUTTON.LNMODE, { chart: undefinedMode, playOptions })).toBe(2);
    expect(resolveBeatorajaOptionRef(BEATORAJA_BUTTON.LNMODE, { playOptions })).toBe(2);
  });

  test('reads the option buttons’ labels off the play options', () => {
    expect(resolveBeatorajaOptionRef(54, { playOptions: { battleMode: 'BATTLE-AS' } })).toBe(3);
    expect(resolveBeatorajaOptionRef(BEATORAJA_BUTTON.HSFIX, { playOptions: { hsFix: 'MAXBPM' } })).toBe(2);
    expect(resolveBeatorajaOptionRef(12345, {})).toBeUndefined();
  });

  test('shows the lamp of the run and the one before it, both hidden without one', () => {
    expect(resolveBeatorajaOptionRef(370, { lamp: 'HARD' })).toBe(6);
    expect(resolveBeatorajaOptionRef(371, { previousLamp: 'NO_PLAY' })).toBe(0);
    expect(resolveBeatorajaOptionRef(371, { lamp: 'HARD', previousLamp: 'EASY' })).toBe(4);
    expect(resolveBeatorajaOptionRef(371, { lamp: 'HARD' })).toBe(-1);
    expect([370, 371].map((ref) => resolveBeatorajaOptionRef(ref, {}))).toEqual([-1, -1]);
  });

  test('takes the gauge images of both sides for the gauge run on in a play, the 1P one alone on a result', () => {
    expect([40, 41, 42].map((ref) => isGaugeRef(ref, 2))).toEqual([true, true, false]);
    expect([40, 41].map((ref) => isGaugeRef(ref, 1))).toEqual([true, false]);
  });
});
