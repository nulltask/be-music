import { computeChartFingerprint, resolveChart } from '@be-music/chart-model';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { parseJSONDocument } from './bms-json-document.ts';
import { parseBMS, parseChart } from './parser.ts';

describe('the sourceFormat of a document', () => {
  const HEADERS = ['#BPM 120', '#WAV01 a.wav', '#WAV02 b.wav'];

  test.each([
    ['5x channels', ['#00151:0101'], [{ kind: 'ln', channel: '11', beat: 4, endBeat: 6 }]],
    ['6x channels', ['#00161:0101'], [{ kind: 'ln', channel: '21', beat: 4, endBeat: 6 }]],
    ['#LNOBJ', ['#LNOBJ 02', '#00111:0102'], [{ kind: 'ln', channel: '11', beat: 4, endBeat: 6 }]],
  ])('json plays by the BMS rules: long notes by %s', (_name, lines, notes) => {
    const source = parseBMS([...HEADERS, ...lines].join('\n'));
    const { sourceFormat: _omitted, ...withoutFormat } = source;
    for (const document of [{ ...source, sourceFormat: 'json' }, withoutFormat]) {
      const json = parseChart(JSON.stringify(document), 'json');
      expect(json).toEqual(source);
      expect(resolveChart(json).notes).toMatchObject(notes);
      expect(computeChartFingerprint(json, { chartPath: undefined })).toBe(
        computeChartFingerprint(source, { chartPath: undefined }),
      );
    }
  });

  test.each(['bms', 'bmson', 'lrx'] as const)('%s is kept', (sourceFormat) => {
    expect(parseJSONDocument(createEmptyJSON(sourceFormat)).sourceFormat).toBe(sourceFormat);
  });

  test.each(['BMS', 'n2s', '', 1, null])('%j is refused', (sourceFormat) => {
    const document = JSON.stringify({ ...createEmptyJSON(), sourceFormat });
    expect(() => parseChart(document, 'json')).toThrow(
      `Invalid Be-Music JSON: sourceFormat ${JSON.stringify(sourceFormat)} is not`,
    );
  });
});

describe('the rank and the TOTAL of a document', () => {
  const read = (metadata: object) => parseJSONDocument({ metadata } as Partial<BeMusicJSON>).metadata;

  test('are values with a unit, and stay absent when the chart has none', () => {
    const rank = { value: 2, unit: 'index' };
    const total = { value: 260, unit: 'absolute' };
    expect(read({ rank, total })).toMatchObject({ rank, total });
    expect(read({ rank: null })).not.toHaveProperty('rank');
    expect(read({})).not.toHaveProperty('total');
  });

  test('follow the rules of a bmson document in percent', () => {
    expect(read({ rank: { value: 0, unit: 'percent' } }).rank).toBeUndefined();
    expect(read({ rank: { value: 0, unit: 'index' } }).rank).toEqual({ value: 0, unit: 'index' });
    expect(read({ total: { value: -250, unit: 'percent' } }).total).toEqual({ value: 250, unit: 'percent' });
    expect(read({ total: { value: -250, unit: 'absolute' } }).total).toEqual({ value: -250, unit: 'absolute' });
  });

  test.each([
    ['rank', 2],
    ['rank', { value: 2 }],
    ['rank', { value: 2, unit: 'absolute' }],
    ['rank', { value: '2', unit: 'index' }],
    ['total', 300],
    ['total', { value: 300, unit: 'index' }],
    ['total', { value: null, unit: 'percent' }],
  ])('refuse %s %j, whose unit is not known', (field, value) => {
    expect(() => read({ [field]: value })).toThrow(`Invalid Be-Music JSON: metadata.${field} must be`);
  });
});

describe('the editor section of a document', () => {
  const read = (editor: unknown) => parseJSONDocument({ editor } as Partial<BeMusicJSON>);

  test('is kept as it is, for every tool', () => {
    const editor = { sketch: { markers: [{ measure: 4, label: 'Chorus' }], zoom: 1.5 }, 'other tool': { empty: {} } };
    const chart = read(editor);
    expect(chart.editor).toEqual(editor);
    expect(chart.editor!.sketch).not.toBe(editor.sketch);
    expect(parseChart(JSON.stringify(chart), 'json').editor).toEqual(editor);
    expect(read({}).editor).toEqual({});
    expect(read(undefined)).not.toHaveProperty('editor');
  });

  test.each([null, [], 'sketch', 1])('%j is refused', (editor) => {
    expect(() => read(editor)).toThrow('Invalid Be-Music JSON: editor must be an object.');
  });

  test.each([null, [], 'zoom', 1])('%j is refused as what a tool keeps', (fields) => {
    expect(() => read({ sketch: fields })).toThrow('Invalid Be-Music JSON: editor["sketch"] must be an object');
  });
});

describe('parseJSONDocument', () => {
  test('preserves exact gain values, clones the map and keeps base-62 slot case through JSON', () => {
    const source = createEmptyJSON('bms');
    source.idBase = 62;
    source.resources.wavGain = { '0a': 0.77 * 0.37, '0A': 1.41, '01': 0 };
    const parsed = parseJSONDocument(source);
    expect(parsed.resources.wavGain).toEqual(source.resources.wavGain);
    expect(parseChart(JSON.stringify(parsed), 'json').resources.wavGain).toEqual(source.resources.wavGain);
    parsed.resources.wavGain!['0a'] = 1;
    expect(source.resources.wavGain['0a']).toBe(0.77 * 0.37);
  });
  test.each([null, [], '0.77', { '01': -1 }, { '01': Infinity }, { '01': '0.77' }])(
    'rejects invalid intrinsic gain metadata: %j',
    (gain) => {
      const source = createEmptyJSON();
      (source.resources as unknown as Record<string, unknown>).wavGain = gain;
      expect(() => parseJSONDocument(source)).toThrow(TypeError);
    },
  );
  test('re-reads an emitted BMS-JSON document the way parseChart reads its text', () => {
    const text = JSON.stringify(parseBMS(['#TITLE Doc', '#BPM 150', '#WAV01 kick.wav', '#00111:01'].join('\n')));
    const json = parseJSONDocument(JSON.parse(text) as Partial<BeMusicJSON>);
    expect(json.metadata.title).toBe('Doc');
    expect(json.resources.wav).toEqual({ '01': 'kick.wav' });
    expect(json).toEqual(parseChart(text, 'json'));
  });

  test('keeps the case of #BASE 62 ids in branches and preserved lines', () => {
    const source = parseBMS(
      ['#BASE 62', '#WAVaa a.wav', '#WAVAA b.wav', '#00111:aa', '#RANDOM 1', '#IF 1', '#00112:aaAA', '#ENDIF'].join(
        '\n',
      ),
    );
    const read = parseChart(JSON.stringify(source), 'json');
    expect(read.bms.controlFlow).toEqual(source.bms.controlFlow);
    expect(read.preservation.bms).toEqual(source.preservation.bms);
    const options = { chartPath: 'chart.bms' };
    expect(computeChartFingerprint(read, options)).toBe(computeChartFingerprint(source, options));
  });
});

test('JSON round-trip preserves stitched bmson resource keys and source-audio coordinates', () => {
  const chart = createEmptyJSON('bmson');
  chart.idBase = 62;
  chart.metadata.total = { value: 300, unit: 'absolute' };
  chart.resources.wav['100'] = 'stage/sample.wav';
  chart.events = [
    {
      measure: 0,
      channel: '11',
      position: [0, 1],
      value: '100',
      bmson: { c: true, sampleOffsetSeconds: 1.25, sampleDurationSeconds: 0.75 },
    },
  ];
  const parsed = parseJSONDocument(JSON.parse(JSON.stringify(chart)));
  expect(parsed.events).toEqual(chart.events);
  expect(parsed.metadata.total).toEqual({ value: 300, unit: 'absolute' });
  expect(parsed.resources.wav['100']).toBe('stage/sample.wav');
  const invalid = JSON.parse(JSON.stringify(chart));
  invalid.events[0].bmson.sampleOffsetSeconds = -1;
  invalid.events[0].bmson.sampleDurationSeconds = 'bad';
  const rejected = parseJSONDocument(invalid);
  expect(rejected.events[0]!.bmson).toEqual({ c: true });
});
