import { parseBMS, parseChart, resolveBMSControlFlowWithDraws } from '@be-music/chart-parser';
import type { BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { listWAVDeclarations } from './wav-lines.ts';

const chart = (...lines: string[]) => parseBMS(lines.join('\n'));
const declared = (json: BeMusicJSON) => listWAVDeclarations(json).map(({ id, path }) => `${id} ${path}`);

describe('bms.wavLines', () => {
  test('is left out where the ids tell the order of the lines', () => {
    const json = chart('#WAV01 a.wav', '#WAV0A b.wav', '#WAVZZ c.wav');
    expect(json.bms).not.toHaveProperty('wavLines');
    expect(declared(json)).toEqual(['01 a.wav', '0A b.wav', 'ZZ c.wav']);
    // LR2 does not read `#BASE 62`.
    expect(chart('#BASE 62', '#WAV0b a.wav', '#WAV0B b.wav').bms).not.toHaveProperty('wavLines');
  });

  test('has every line of another order, with the names later lines replace', () => {
    const json = chart('#WAV02 b.wav', '#WAV01 old.wav', '#WAV01 a.wav');
    expect(json.bms.wavLines).toEqual([{ id: '02' }, { id: '01', path: 'old.wav' }, { id: '01' }]);
    expect(declared(json)).toEqual(['02 b.wav', '01 old.wav', '01 a.wav']);
    expect(declared(parseChart(JSON.stringify(json), 'json'))).toEqual(declared(json));
  });

  test('follows an edited chart: a new id comes last, and one that is gone is skipped', () => {
    const json = chart('#WAV02 b.wav', '#WAV01 a.wav');
    json.resources.wav['00'] = 'new.wav';
    delete json.resources.wav['02'];
    json.resources.wav['01'] = 'renamed.wav';
    expect(declared(json)).toEqual(['01 renamed.wav', '00 new.wav']);
  });

  test('ends the lines of an id with the name the chart plays', () => {
    const json = chart('#WAV02 b.wav', '#WAV01 a.wav');
    json.bms.wavLines = [{ id: '02' }, { id: '01' }, { id: '01', path: 'old.wav' }];
    expect(declared(json)).toEqual(['02 b.wav', '01 a.wav', '01 a.wav']);
  });

  test('has the lines of the branches a chart takes at their places in the file', () => {
    const json = chart(
      '#WAV01 a.wav',
      '#RANDOM 2',
      '#IF 1',
      '#WAV05 one.wav',
      '#WAV02 replaced.wav',
      '#ELSE',
      '#WAV05 two.wav',
      '#ENDIF',
      '#ENDRANDOM',
      '#WAV02 b.wav',
      '#RANDOM 1',
      '#IF 1',
      '#WAV01 last.wav',
      '#ENDIF',
      '#ENDRANDOM',
    );
    const headers = json.bms.controlFlow.filter((entry) => entry.kind === 'header');
    expect(headers.map(({ wavLinesAbove }) => wavLinesAbove)).toEqual([1, 1, 1, undefined]);
    const taking = (value: number) =>
      resolveBMSControlFlowWithDraws(json, [
        { command: 'RANDOM', range: 2, value },
        { command: 'RANDOM', range: 1, value: 1 },
      ]);
    expect(declared(taking(1))).toEqual(['01 a.wav', '05 one.wav', '02 replaced.wav', '02 b.wav', '01 last.wav']);
    expect(declared(taking(2))).toEqual(['01 a.wav', '05 two.wav', '02 b.wav', '01 last.wav']);
  });
});
