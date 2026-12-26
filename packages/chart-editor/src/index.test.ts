import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEmptyJSON, type BeMusicJSON } from '../../chart-source/src/index.ts';
import { parseChartFile, resolveBMSControlFlow } from '../../chart-parser/src/index.ts';
import { describe, expect, test } from 'vite-plus/test';
import {
  addNote,
  createBlankJSON,
  deleteNote,
  exportChart,
  importChart,
  listNotes,
  loadJSONFile,
  saveJSONFile,
  setMetadata,
} from './index.ts';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const unifiedBMSChartPath = resolve(rootDir, 'test/fixtures/four-measure-command-combo-test.bms');
describe('editor', () => {
  test('editor: createBlankJSON returns an empty JSON-based chart', () => {
    const json = createBlankJSON();
    expect(json.sourceFormat).toBe('json');
    expect(json.format).toBe('be-music-json/0.1.0');
    expect(json.metadata.bpm).toBe(130);
  });

  test('editor: setMetadata handles known keys, extras, and BPM validation', () => {
    let json = createEmptyJSON('json');
    json = setMetadata(json, 'title', 'Song');
    json = setMetadata(json, 'subtitle', 'Sub');
    json = setMetadata(json, 'artist', 'Composer');
    json = setMetadata(json, 'comment', 'Test comment');
    json = setMetadata(json, 'stagefile', 'stage.png');
    json = setMetadata(json, 'playlevel', '12.5');
    json = setMetadata(json, 'rank', '3');
    json = setMetadata(json, 'total', '250');
    json = setMetadata(json, 'difficulty', '4');
    json = setMetadata(json, 'bpm', '150');
    json = setMetadata(json, 'wavcmd', 'legacy');

    expect(json.metadata.title).toBe('Song');
    expect(json.metadata.subtitle).toBe('Sub');
    expect(json.metadata.artist).toBe('Composer');
    expect(json.metadata.comment).toBe('Test comment');
    expect(json.metadata.stageFile).toBe('stage.png');
    expect(json.metadata.playLevel).toBe(12.5);
    expect(json.metadata.rank).toBe(3);
    expect(json.metadata.total).toBe(250);
    expect(json.metadata.difficulty).toBe(4);
    expect(json.metadata.bpm).toBe(150);
    expect(json.metadata.extras.WAVCMD).toBe('legacy');

    const previousBPM = json.metadata.bpm;
    json = setMetadata(json, 'bpm', '-10');
    expect(json.metadata.bpm).toBe(previousBPM);

    json = setMetadata(json, 'playlevel', '安心');
    expect(json.metadata.playLevel).toBe('安心');
  });

  test('editor: addNote/listNotes/deleteNote support normalization and fractional position comparison', () => {
    let json = createEmptyJSON('json');
    json = addNote(json, {
      measure: 2,
      channel: '1a',
      positionNumerator: 10,
      positionDenominator: 4,
      value: 'f',
    });
    json = addNote(json, {
      measure: 1,
      channel: '11',
      positionNumerator: 1,
      positionDenominator: 2,
      value: '01',
    });
    json = addNote(json, {
      measure: 1,
      channel: '11',
      positionNumerator: 2,
      positionDenominator: 4,
      value: '02',
    });
    json = addNote(json, {
      measure: 1,
      channel: '12',
      positionNumerator: 1,
      positionDenominator: 2,
      value: '09',
    });
    json = addNote(json, {
      measure: 1,
      channel: '11',
      positionNumerator: Number.NaN,
      positionDenominator: 0,
      value: '03',
    });

    const listed = listNotes(json);
    expect(
      listed.map((event) => [event.measure, event.channel, event.position[0], event.position[1], event.value]),
    ).toEqual([
      [1, '11', 0, 1, '03'],
      [1, '11', 1, 2, '01'],
      [1, '11', 2, 4, '02'],
      [1, '12', 1, 2, '09'],
      [2, '1A', 3, 4, '0F'],
    ]);
    expect(json.measures.some((measure) => measure.index === 2)).toBe(true);

    const removedByValue = deleteNote(json, {
      measure: 1,
      channel: '11',
      positionNumerator: 1,
      positionDenominator: 2,
      value: '01',
    });
    expect(removedByValue.events.some((event) => event.value === '01')).toBe(false);
    expect(removedByValue.events.some((event) => event.value === '02')).toBe(true);

    const removedByPosition = deleteNote(json, {
      measure: 1,
      channel: '11',
      positionNumerator: 1,
      positionDenominator: 2,
    });
    expect(removedByPosition.events.some((event) => event.value === '01')).toBe(false);
    expect(removedByPosition.events.some((event) => event.value === '02')).toBe(false);
    expect(removedByPosition.events.some((event) => event.channel === '12' && event.value === '09')).toBe(true);
  });

  test('editor: normalizes incomplete JSON to defaults during operations', () => {
    const broken = {
      ...createEmptyJSON('json'),
      metadata: undefined,
      resources: undefined,
      measures: [
        { index: 0, length: 1 },
        { index: Number.NaN, length: Number.NaN },
      ],
    } as unknown as BeMusicJSON;

    const normalized = setMetadata(broken, 'genre', 'TEST');
    expect(normalized.metadata.bpm).toBe(130);
    expect(normalized.metadata.extras).toEqual({});
    expect(normalized.resources.wav).toEqual({});
    expect(normalized.resources.bmp).toEqual({});
    expect(normalized.resources.bpm).toEqual({});
    expect(normalized.resources.stop).toEqual({});
    expect(normalized.resources.text).toEqual({});
    expect(normalized.measures).toEqual([{ index: 0, length: 1 }]);
  });

  test('editor: saveJSONFile/loadJSONFile round-trip chart files', async () => {
    const tempDir = await mkdtemp(resolve(tmpdir(), 'bms-editor-test-'));
    try {
      let json = createEmptyJSON('json');
      json = addNote(json, {
        measure: 0,
        channel: '11',
        positionNumerator: 0,
        positionDenominator: 1,
        value: '01',
      });

      const path = resolve(tempDir, 'chart.json');
      await saveJSONFile(path, json);
      const loaded = await loadJSONFile(path);

      expect(loaded.sourceFormat).toBe('json');
      expect(loaded.events).toHaveLength(1);
      const text = await readFile(path, 'utf8');
      expect(text.endsWith('\n')).toBe(true);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test('editor: exportChart outputs .bms and .bmson', async () => {
    const tempDir = await mkdtemp(resolve(tmpdir(), 'bms-editor-export-'));
    try {
      let json = createEmptyJSON('json');
      json.metadata.title = 'Export Test';
      json.resources.wav['01'] = 'sample.wav';
      json.events.push({ measure: 0, channel: '11', position: [0, 1], value: '01' });

      const bmsPath = resolve(tempDir, 'out.bms');
      const bmsonPath = resolve(tempDir, 'out.bmson');
      await exportChart(bmsPath, json);
      await exportChart(bmsonPath, json);

      const [bmsParsed, bmsonParsed] = await Promise.all([parseChartFile(bmsPath), parseChartFile(bmsonPath)]);
      expect(bmsParsed.sourceFormat).toBe('bms');
      expect(bmsonParsed.sourceFormat).toBe('bmson');
      expect((await readFile(bmsPath, 'utf8')).length).toBeGreaterThan(0);
      expect((await readFile(bmsonPath, 'utf8')).length).toBeGreaterThan(0);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  describe('editor: import → save → load → export', () => {
    /** The chart as read from `source`, and as read back from the .bms exported from its saved JSON. */
    async function exportBack(source: Uint8Array): Promise<{ before: BeMusicJSON; after: BeMusicJSON }> {
      const tempDir = await mkdtemp(resolve(tmpdir(), 'bms-editor-reexport-'));
      const [sourcePath, jsonPath, outputPath] = ['in.bms', 'chart.json', 'out.bms'].map((name) =>
        resolve(tempDir, name),
      ) as [string, string, string];
      try {
        await writeFile(sourcePath, source);
        await saveJSONFile(jsonPath, await importChart(sourcePath));
        await exportChart(outputPath, await loadJSONFile(jsonPath));
        return { before: await parseChartFile(sourcePath), after: await parseChartFile(outputPath) };
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    }

    test('keeps the Japanese text of a chart that declares #CHARSET Shift_JIS', async () => {
      const { before, after } = await exportBack(
        Buffer.concat([
          Buffer.from('#CHARSET Shift_JIS\n#TITLE '),
          Buffer.from([0x8b, 0xc8, 0x8a, 0x79]), // 曲楽
          Buffer.from('\n#BPM 120\n#WAV01 a.wav\n#00111:01\n'),
        ]),
      );
      expect(before.metadata.title).toBe('曲楽');
      expect(after.metadata.title).toBe('曲楽');
    });

    test('keeps the sound of a #BASE 62 note inside #RANDOM', async () => {
      const { before, after } = await exportBack(
        Buffer.from(
          '#BASE 62\n#BPM 120\n#WAVaa a.wav\n#WAVAA b.wav\n#RANDOM 1\n#IF 1\n#00111:aa\n#ENDIF\n#ENDRANDOM\n',
        ),
      );
      const sounds = (json: BeMusicJSON) => {
        const { events, resources } = resolveBMSControlFlow(json, { random: () => 0 });
        return events.map(({ value }) => resources.wav[value]);
      };
      expect(sounds(before)).toEqual(['a.wav']);
      expect(sounds(after)).toEqual(['a.wav']);
    });
  });

  test('editor: importChart loads chart files', async () => {
    const json = await importChart(unifiedBMSChartPath);
    expect(json.sourceFormat).toBe('bms');
    expect(json.events.length).toBeGreaterThan(0);
  });

  test('editor: the test/fixtures sample quartet is a live import → edit → export round trip', async () => {
    // `test/fixtures` ships four files that only mean anything as a set:
    //
    //   sample.bms             the source chart
    //   sample.json            what `importChart` produces from it
    //   sample.roundtrip.bmson the same chart exported to bmson
    //   sample.edit.json       the same chart after one retitle and one added note
    //   sample.edited.bms      what `exportChart` writes back out from that edit
    //
    // Checking them against the live pipeline is what keeps them from silently going stale: before this test they
    // still carried a pre-`bms`/`bmson`-extension shape that no current code path can produce.
    const imported = await importChart(resolve(rootDir, 'test/fixtures/sample.bms'));
    const expectedImport = await loadJSONFile(resolve(rootDir, 'test/fixtures/sample.json'));
    expect(imported).toEqual(expectedImport);

    let edited = setMetadata(imported, 'title', 'Edited Sample');
    edited = addNote(edited, {
      measure: 3,
      channel: '11',
      positionNumerator: 1,
      positionDenominator: 2,
      value: '01',
    });
    const expectedEdit = await loadJSONFile(resolve(rootDir, 'test/fixtures/sample.edit.json'));
    expect(edited).toEqual(expectedEdit);

    const tempDir = await mkdtemp(resolve(tmpdir(), 'bms-editor-fixture-'));
    try {
      const bmsPath = resolve(tempDir, 'sample.edited.bms');
      const bmsonPath = resolve(tempDir, 'sample.roundtrip.bmson');
      await exportChart(bmsPath, edited);
      await exportChart(bmsonPath, imported);

      const [writtenBMS, expectedBMS, writtenBmson, expectedBmson] = await Promise.all([
        readFile(bmsPath, 'utf8'),
        readFile(resolve(rootDir, 'test/fixtures/sample.edited.bms'), 'utf8'),
        readFile(bmsonPath, 'utf8'),
        readFile(resolve(rootDir, 'test/fixtures/sample.roundtrip.bmson'), 'utf8'),
      ]);
      expect(writtenBMS).toBe(expectedBMS);
      expect(writtenBmson).toBe(expectedBmson);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
