import { describe, expect, test } from 'vite-plus/test';
import {
  cloneEvents,
  cloneJSON,
  createEmptyJSON,
  DEFAULT_BPM,
  ensureMeasure,
  intToBase36,
  normalizeChannel,
  normalizeObjectKey,
  isPreparedChart,
  parseBmsonSubartist,
  type BeMusicEvent,
  type PreparedChart,
} from './index.ts';

describe('json', () => {
  test('cloneJSON copies optional intrinsic WAV gains independently without adding them to old charts', () => {
    const source = createEmptyJSON();
    expect(cloneJSON(source).prepared?.wavGain).toBeUndefined();
    const wavGain = { '01': 0.77, '0a': 0.37 };
    source.prepared = { wavGain };
    const cloned = cloneJSON(source);
    expect(cloned.prepared).toEqual({ wavGain });
    cloned.prepared!.wavGain!['01'] = 0;
    expect(wavGain['01']).toBe(0.77);
  });
  test('cloneJSON copies what editing tools keep, and refuses what a JSON file would lose', () => {
    expect(cloneJSON(createEmptyJSON())).not.toHaveProperty('editor');
    const source = createEmptyJSON();
    source.editor = JSON.parse('{"sketch":{"markers":[{"measure":4}],"__proto__":{"label":"kept"}},"empty":{}}');
    const cloned = cloneJSON(source);
    expect(JSON.stringify(cloned.editor)).toBe(JSON.stringify(source.editor));
    expect(cloned.editor!.sketch!.markers).not.toBe(source.editor!.sketch!.markers);
    for (const zoom of [undefined, Number.NaN, () => 1]) {
      source.editor = { sketch: { zoom } } as unknown as typeof source.editor;
      expect(() => cloneJSON(source)).toThrow('Invalid Be-Music JSON: editor["sketch"] must be an object');
    }
  });

  test('cloneJSON keeps the order of the lines that set a measure length', () => {
    const source = createEmptyJSON('bms');
    source.measures = [
      { index: 2, length: 0.5, bmsLineOrder: 4 },
      { index: 3, length: 2 },
    ];
    source.bms.controlFlow = [
      { kind: 'object', measure: 2, channel: '02', events: [], measureLength: 3, bmsLineOrder: 1 },
    ];
    const cloned = cloneJSON(source);
    expect(cloned.measures).toStrictEqual(source.measures);
    expect(cloned.bms.controlFlow).toStrictEqual(source.bms.controlFlow);
    cloned.measures[0]!.length = 1;
    expect(source.measures[0]!.length).toBe(0.5);
  });

  test('cloneJSON copies the LRX blocks independently and adds none to other charts', () => {
    expect('lrx' in cloneJSON(createEmptyJSON())).toBe(false);
    const source = createEmptyJSON('lrx');
    source.lrx = { laneType: 3, barTicks: [0, 1920] };
    source.events.push({ measure: 0, channel: '11', position: [0, 1], value: '01', lrx: { length: 480 } });
    const cloned = cloneJSON(source);
    expect(cloned.lrx).toEqual(source.lrx);
    expect(cloned.events[0]!.lrx).toEqual({ length: 480 });
    cloned.lrx!.barTicks!.push(3840);
    cloned.events[0]!.lrx!.length = 1;
    expect(source.lrx.barTicks).toEqual([0, 1920]);
    expect(source.events[0]!.lrx).toEqual({ length: 480 });
  });
  test('cloneEvents copies every field of the events without sharing any', () => {
    const source: BeMusicEvent[] = [
      { measure: 1, channel: '11', position: [1, 2], value: '01', bmsLineOrder: 3, lr2LineOrder: 3 },
      {
        measure: 0,
        channel: '12',
        position: [0, 1],
        value: '02',
        bmson: { l: 240, extraFields: { vendor: { tags: [1, null] } } },
        lrx: { length: 480 },
        prepared: { conditional: { block: 0, branch: 1 } },
      },
    ];
    const before = structuredClone(source);
    const cloned = cloneEvents(source);
    expect(cloned).toStrictEqual(source);
    expect(cloned[0]!.position).not.toBe(source[0]!.position);
    cloned[0]!.value = 'ZZ';
    cloned[1]!.bmson!.l = 1;
    cloned[1]!.lrx!.length = 1;
    cloned[1]!.prepared!.conditional!.branch = 0;
    expect(source).toStrictEqual(before);
    expect(cloneEvents([])).toEqual([]);
  });
  test('cloneJSON preserves LRX BGA transforms without sharing their arrays', () => {
    const source = createEmptyJSON('lrx');
    source.lrx = {
      bga: [
        { slot: 0, tick: 0, image: 1, key: '01' },
        {
          slot: 1,
          tick: 480,
          image: 2,
          key: '02',
          src: [0, 0, 256, 256],
          dst: [16, 32, 128, 128],
          color: [255, 128, 255, 255],
        },
      ],
    };
    const cloned = cloneJSON(source);
    expect(cloned.lrx).toStrictEqual(source.lrx);
    cloned.lrx!.bga![1]!.src![0] = 10;
    cloned.lrx!.bga![1]!.dst![1] = 40;
    cloned.lrx!.bga![1]!.color![2] = 128;
    expect(source.lrx.bga?.[1]).toMatchObject({
      src: [0, 0, 256, 256],
      dst: [16, 32, 128, 128],
      color: [255, 128, 255, 255],
    });
  });

  test('cloneJSON preserves warnings about recovered chart data', () => {
    const source = createEmptyJSON('bmson');
    source.diagnostics = [
      { code: 'legacy-bmson', message: 'Legacy bmson format', position: { kind: 'field', path: 'version' } },
    ];
    expect(cloneJSON(source).diagnostics).toEqual(source.diagnostics);
  });
  test('cloneJSON copies optional per-slot source formats independently', () => {
    const source = createEmptyJSON('bmson');
    expect(cloneJSON(source).prepared).toBeUndefined();
    const prepared = (): PreparedChart => ({
      wavSourceFormat: { a1: 'bms' },
      bmpSourceFormat: { b1: 'bms' },
      wavSynthesis: { a1: { definition: 'P0 N60', bpm: 120, voice: '0:01' } },
    });
    source.prepared = prepared();
    const cloned = cloneJSON(source).prepared!;
    expect(cloned).toEqual(prepared());
    cloned.wavSynthesis!.a1!.bpm = 60;
    cloned.wavSourceFormat!.a1 = 'bmson';
    cloned.bmpSourceFormat!.b1 = 'bmson';
    expect(source.prepared).toEqual(prepared());
  });
  test('json: createEmptyJSON initializes defaults and preservation layers', () => {
    const json = createEmptyJSON();
    expect(json.sourceFormat).toBe('bms');
    expect(json.metadata.bpm).toBe(DEFAULT_BPM);
    expect(json.events).toEqual([]);
    expect(json.bmson.bga.layerEvents).toEqual([]);
    expect(json.preservation.bms.sourceLines).toEqual([]);
    expect(json.preservation.bmson.soundChannels).toEqual([]);
  });

  test('json: createEmptyJSON accepts sourceFormat', () => {
    const json = createEmptyJSON('bmson');
    expect(json.sourceFormat).toBe('bmson');
  });

  test('json: cloneJSON returns a deep copy', () => {
    const source = createEmptyJSON('bms');
    source.metadata.title = 'original';
    source.events.push({
      measure: 0,
      channel: '11',
      position: [0, 1],
      value: '01',
    });
    source.metadata.total = { value: 300, unit: 'absolute' };
    const line = () => ({
      kind: 'object' as const,
      measure: 0,
      channel: '11',
      events: [{ measure: 0, channel: '11', position: [0, 1] as [number, number], value: '01' }],
    });
    source.preservation.bms.sourceLines.push({ kind: 'header', command: 'TITLE', value: 'original' }, line());
    source.preservation.bmson.soundChannels.push({
      name: 'sample.wav',
      notes: [{ x: 1, y: 0, l: 120, c: true }],
    });
    source.resources.speed['01'] = 1.5;

    const cloned = cloneJSON(source);
    cloned.metadata.title = 'changed';
    cloned.events[0]!.value = '02';
    cloned.metadata.total!.value = 200;
    cloned.preservation.bms.sourceLines[1] = { ...line(), channel: '12' };
    cloned.preservation.bms.sourceLines[0] = { kind: 'header', command: 'TITLE', value: 'changed' };
    cloned.preservation.bmson.soundChannels[0]!.notes[0]!.y = 240;
    cloned.resources.speed['01'] = 2;

    expect(source.metadata.title).toBe('original');
    expect(source.events[0]!.value).toBe('01');
    expect(source.metadata.total).toEqual({ value: 300, unit: 'absolute' });
    expect(source.preservation.bms.sourceLines[1]).toEqual(line());
    expect(source.preservation.bms.sourceLines[0]).toEqual({ kind: 'header', command: 'TITLE', value: 'original' });
    expect(source.preservation.bmson.soundChannels[0]!.notes[0]!.y).toBe(0);
    expect(source.resources.speed['01']).toBe(1.5);
  });

  test('json: cloneJSON copies every resource table independently', () => {
    const source = createEmptyJSON('bms');
    source.resources = {
      wav: { '01': 'kick.wav' },
      bmp: { '01': 'back.png' },
      bpm: { '01': 150 },
      stop: { '01': 48 },
      scroll: { '01': 2 },
      speed: { '01': 1.5 },
      exRank: { '01': '50' },
      text: { '01': 'hello' },
    };

    const cloned = cloneJSON(source);

    expect(cloned.resources).toEqual(source.resources);
    expect(Object.keys(cloned.resources)).toEqual(Object.keys(source.resources));
    for (const key of ['wav', 'bmp', 'bpm', 'stop', 'text'] as const) {
      expect(cloned.resources[key]).not.toBe(source.resources[key]);
    }
  });

  test('json: cloneJSON preserves omitted optional fields', () => {
    const source = createEmptyJSON('bms');
    source.bms.lnObjs = undefined;
    source.bmson.info.subartists = undefined;

    const cloned = cloneJSON(source);
    expect(cloned.bms.lnObjs).toBeUndefined();
    expect(cloned.bmson.info.subartists).toBeUndefined();
  });

  test('json: cloneJSON deep-copies preserved bmson scroll_events and leaves them out when absent', () => {
    const source = createEmptyJSON('bmson');
    expect(cloneJSON(source).preservation.bmson.scrollEvents).toBeUndefined();

    source.preservation.bmson.scrollEvents = [{ y: 240, rate: 0.5 }];
    const cloned = cloneJSON(source);
    cloned.preservation.bmson.scrollEvents![0]!.rate = 2;
    expect(source.preservation.bmson.scrollEvents).toEqual([{ y: 240, rate: 0.5 }]);
  });

  test('json: normalizeObjectKey / normalizeChannel', () => {
    expect(normalizeObjectKey('')).toBe('00');
    expect(normalizeObjectKey('a')).toBe('0A');
    expect(normalizeObjectKey(' a ')).toBe('0A');
    expect(normalizeObjectKey('!')).toBe('0!');
    expect(normalizeObjectKey('a!')).toBe('A!');
    expect(normalizeObjectKey('a1')).toBe('A1');
    expect(normalizeObjectKey(' abc ')).toBe('AB');
    expect(normalizeObjectKey('xyz')).toBe('XY');
    expect(normalizeChannel('1a')).toBe('1A');
    expect(normalizeChannel(' abc ')).toBe('AB');
  });

  test('json: intToBase36 encodes compact identifiers', () => {
    expect(intToBase36(0)).toBe('00');
    expect(intToBase36(35)).toBe('0Z');
    expect(intToBase36(36)).toBe('10');
    expect(intToBase36(37, 1)).toBe('1');
    expect(intToBase36(-1)).toBe('00');
    expect(intToBase36(Number.POSITIVE_INFINITY, 3)).toBe('000');
    expect(intToBase36(1, 4)).toBe('0001');
  });

  test('json: ensureMeasure creates and reuses measures', () => {
    const json = createEmptyJSON();
    const created = ensureMeasure(json, 2);
    created.length = 0.75;
    const found = ensureMeasure(json, 2);
    expect(found).toBe(created);
    expect(json.measures.find((measure) => measure.index === 2)?.length).toBe(0.75);
  });

  test('json: ensureMeasure appends after the last measure and finds earlier entries', () => {
    const json = createEmptyJSON();
    const early = { index: 1, length: 0.75 };
    const late = { index: 4, length: 1.5 };
    json.measures.push(early, late);

    expect(ensureMeasure(json, 1)).toBe(early);

    const created = ensureMeasure(json, 6);
    expect(created).toEqual({ index: 6, length: 1 });
    expect(json.measures.at(-1)).toBe(created);
  });

  test('parseBmsonSubartist splits "role:name" entries case-insensitively', () => {
    expect(parseBmsonSubartist('illust:foo')).toEqual({ role: 'illust', name: 'foo' });
    expect(parseBmsonSubartist('OBJ:bar')).toEqual({ role: 'obj', name: 'bar' });
    // Whitespace around either half is trimmed.
    expect(parseBmsonSubartist('  music  :  baz  ')).toEqual({ role: 'music', name: 'baz' });
  });

  test('parseBmsonSubartist treats colon-less entries as bare names', () => {
    expect(parseBmsonSubartist('Anonymous')).toEqual({ name: 'Anonymous' });
    expect(parseBmsonSubartist('  trimmed  ')).toEqual({ name: 'trimmed' });
  });

  test('parseBmsonSubartist handles edge inputs gracefully', () => {
    expect(parseBmsonSubartist('')).toEqual({ name: '' });
    // A leading colon (no role) collapses to a bare name so consumers don't see a phantom empty-string role.
    expect(parseBmsonSubartist(':just a name')).toEqual({ name: 'just a name' });
    // A trailing colon yields role with empty name.
    expect(parseBmsonSubartist('artist:')).toEqual({ role: 'artist', name: '' });
    expect(parseBmsonSubartist(null as unknown as string)).toEqual({ name: '' });
  });
});

test.each([
  ['  ', '00'],
  [' a ', '0a'],
  [' ! ', '0!'],
  [' aZ ', 'aZ'],
  [' a! ', 'A!'],
  [' !a ', '!A'],
  ['0a', '0a'],
])('base-62 BMS resource key %j becomes %j', (input, expected) => {
  expect(normalizeObjectKey(input, 62)).toBe(expected);
});

test('bmson resource keys can exceed two characters without changing BMS token normalization', () => {
  expect(normalizeObjectKey('100', 62, true)).toBe('100');
  expect(normalizeObjectKey(' aZ1 ', 62, true)).toBe('aZ1');
  expect(normalizeObjectKey(' abc ', 36, true)).toBe('ABC');
  expect(normalizeObjectKey('100', 62)).toBe('10');
  expect(normalizeObjectKey('a', 62, true)).toBe('0a');
});

test('cloneJSON owns ordered option declarations and does not add optional metadata to legacy charts', () => {
  const source = createEmptyJSON();
  expect(cloneJSON(source).bms.options).toBeUndefined();
  source.bms.options = ['774:HI-SPEED_x2.00', 'charatbeatHDX:BGAMODE 0'];
  source.bms.optionHeadersInControlFlow = true;
  const cloned = cloneJSON(source);
  expect(cloned.bms.optionHeadersInControlFlow).toBe(true);
  cloned.bms.options![0] = '774:HIDDEN_STEALTH';
  expect(source.bms.options[0]).toBe('774:HI-SPEED_x2.00');
});

test('cloneJSON copies #CONDITIONAL blocks and the branch tags of events', () => {
  const json = createEmptyJSON('bms');
  const prepared: PreparedChart = {
    conditionalReversals: [{ blocks: [{ branch: 0, defaultBranch: 1, timeUs: 5000000 }], reversalTimeUs: 6000000 }],
    conditionalBlocks: [
      { measure: 1, branches: [{ default: true }] },
      {
        parent: { block: 0, branch: 0 },
        measureLengths: [{ branch: 0, index: 3, length: 2 }],
        measure: 2.5,
        branches: [{ when: 'MISS>=1' }, { default: true }],
      },
    ],
  };
  const tag = { block: 0, branch: 1 };
  json.prepared = prepared;
  json.events = [{ measure: 3, channel: '11', position: [0, 1], value: '01', prepared: { conditional: tag } }];
  const copy = cloneJSON(json);
  expect(copy.prepared).toEqual(prepared);
  const { conditionalReversals: reversals, conditionalBlocks: blocks } = copy.prepared!;
  expect(reversals![0]!.blocks).not.toBe(prepared.conditionalReversals![0]!.blocks);
  expect(blocks![1]!.parent).not.toBe(prepared.conditionalBlocks![1]!.parent);
  expect(blocks![1]!.measureLengths).not.toBe(prepared.conditionalBlocks![1]!.measureLengths);
  expect(blocks).not.toBe(prepared.conditionalBlocks);
  expect(blocks![0]!.branches).not.toBe(prepared.conditionalBlocks![0]!.branches);
  expect(copy.events[0]!.prepared!.conditional).toEqual(tag);
  expect(copy.events[0]!.prepared!.conditional).not.toBe(tag);
});

test('isPreparedChart finds what preparing a chart worked out, on the chart and on any of its objects', () => {
  const chart = createEmptyJSON('bmson');
  const event: BeMusicEvent = { measure: 0, channel: '11', position: [0, 1], value: '01' };
  chart.events = [event, { ...event, channel: '12' }];
  expect(isPreparedChart(chart)).toBe(false);
  expect(isPreparedChart({ ...chart, prepared: {} })).toBe(true);
  expect(isPreparedChart({ ...chart, events: [event, { ...event, prepared: { sampleOffsetSeconds: 0 } }] })).toBe(true);
  // What a document of another shape has instead.
  expect(isPreparedChart({})).toBe(false);
  expect(isPreparedChart({ events: [null] })).toBe(false);
});
