import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveChart } from '../../chart-model/src/index.ts';
import { createEmptyJSON, type BeMusicEvent, type BeMusicJSON } from '../../chart-source/src/index.ts';
import { parseBMS, parseChartFile, resolveBMSControlFlow } from '../../chart-parser/src/index.ts';
import { stringifyBMS } from '../../chart-writer/src/index.ts';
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
  test('editor: createBlankJSON returns an empty chart that plays by the BMS rules', () => {
    const json = createBlankJSON();
    expect(json.sourceFormat).toBe('bms');
    expect(json.format).toBe('be-music-json/0.0.0');
    expect(json.metadata.bpm).toBe(130);
  });

  test('editor: setMetadata handles known keys, extras, and BPM validation', () => {
    let json = createEmptyJSON('bms');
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
    expect(json.metadata.rank).toEqual({ value: 3, unit: 'index' });
    expect(json.metadata.total).toEqual({ value: 250, unit: 'absolute' });
    expect(json.metadata.difficulty).toBe(4);
    expect(json.metadata.bpm).toBe(150);
    expect(json.bms.wavCmds).toEqual(['legacy']);

    for (const refused of ['0', 'fast']) {
      expect(setMetadata(json, 'bpm', refused).metadata.bpm).toBe(150);
    }
    json = setMetadata(json, 'bpm', '-10');
    expect(json.metadata.bpm).toBe(-10);

    json = setMetadata(json, 'playlevel', '安心');
    expect(json.metadata.playLevel).toBe('安心');
  });

  describe('editor: metadata set between an import and an export', () => {
    const bms = [
      '#PLAYER 1',
      '#TITLE t',
      '#BPM -150',
      '#BANNER old.png',
      '#LNTYPE 1',
      '#VOLWAV 50',
      '#WAV01 a.wav',
      '#00111:0101',
    ].join('\n');
    const bmson = JSON.stringify({
      version: '1.0.0',
      info: {
        title: 't',
        subtitle: 's',
        artist: 'a',
        genre: 'g',
        mode_hint: 'beat-7k',
        init_bpm: 150,
        level: 3,
        judge_rank: 100,
        total: 200,
        resolution: 240,
        ln_type: 1,
        banner_image: 'old.png',
        back_image: 'old.png',
        eyecatch_image: 'old.png',
        preview_music: 'old.ogg',
      },
      sound_channels: [{ name: 'a.wav', notes: [{ x: 1, y: 960 }] }],
    });

    /** Runs the commands `import`, `set-meta` (with `key`) and `export`, and reads the chart they wrote. */
    async function edit(source: string, extension: string, key?: string, value = ''): Promise<string> {
      const tempDir = await mkdtemp(resolve(tmpdir(), 'bms-editor-test-'));
      try {
        const chartPath = resolve(tempDir, `chart.${extension}`);
        const jsonPath = resolve(tempDir, 'chart.json');
        await writeFile(chartPath, source);
        await saveJSONFile(jsonPath, await importChart(chartPath));
        if (key !== undefined) await saveJSONFile(jsonPath, setMetadata(await loadJSONFile(jsonPath), key, value));
        await exportChart(chartPath, await loadJSONFile(jsonPath));
        return await readFile(chartPath, 'utf8');
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    }

    test('does not save a chart prepared for play, in the chart or in one of its objects', async () => {
      const chart = createBlankJSON();
      const event: BeMusicEvent = { measure: 1, channel: '11', position: [0, 1], value: '01' };
      const tempDir = await mkdtemp(resolve(tmpdir(), 'bms-editor-test-'));
      try {
        const jsonPath = resolve(tempDir, 'chart.json');
        for (const prepared of [
          { ...chart, prepared: { wavGain: { '01': 0.5 } } },
          { ...chart, events: [event, { ...event, prepared: { conditional: { block: 0, branch: 1 } } }] },
        ])
          await expect(saveJSONFile(jsonPath, prepared)).rejects.toThrow('prepared for play');
        await expect(readFile(jsonPath)).rejects.toThrow('ENOENT');
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    test('adds and takes out an #OPTION of a chart that has one inside #RANDOM', async () => {
      const branches = ['#RANDOM 2', '#IF 1', '#OPTION 774:B', '#ENDIF', '#ENDRANDOM'];
      const source = ['#BPM 120', '#OPTION 774:A', ...branches, '#00111:01'].join('\n');
      const written = async (value?: string) =>
        (await edit(source, 'bms', value === undefined ? undefined : 'option', value))
          .split(/\r?\n/)
          .filter((line) => /^#(?:OPTION|RANDOM|IF|END)/.test(line));
      expect(await written()).toEqual(['#OPTION 774:A', ...branches]);
      expect(await written('774:C')).toEqual(['#OPTION 774:A', ...branches, '#OPTION 774:C']);
      expect(await written('')).toEqual(branches);
    });

    test.each([
      ['title', 'new', ['#TITLE new']],
      ['banner', 'new.png', ['#BANNER new.png']],
      ['volwav', '80', ['#VOLWAV 80']],
      ['LNTYPE', '2', ['#LNTYPE 2']],
      ['player', '3', ['#PLAYER 3']],
      ['wav01', 'b.wav', ['#WAV01 b.wav']],
      ['maker', 'someone', ['#MAKER someone']],
      ['bpm', '-180', ['#BPM -180']],
      ['base', '62', ['#BASE 62']],
    ])('replaces the BMS header %s', async (key, value, lines) => {
      const written = (await edit(bms, 'bms', key, value)).split(/\r?\n/);
      const command = lines[0]!.split(' ')[0]!;
      expect(written.filter((line) => line.startsWith(`${command} `))).toEqual(lines);
    });

    test.each(['banner', 'volwav', 'LNTYPE', 'player', 'wav01'])(
      'an empty value takes the BMS header %s out and no other',
      async (key) => {
        // An edited chart is laid out anew, with an `#ARTIST` line whether it has one or not.
        const headersOf = (chart: string) =>
          chart
            .split(/\r?\n/)
            .filter((line) => /^#[A-Z]/.test(line) && line !== '#ARTIST ')
            .sort();
        const before = headersOf(await edit(bms, 'bms'));
        const after = headersOf(await edit(bms, 'bms', key, ''));
        expect(before.filter((line) => !after.includes(line))).toEqual([
          expect.stringMatching(new RegExp(`^#${key} `, 'i')),
        ]);
        expect(after).toHaveLength(before.length - 1);
      },
    );

    test.each([
      ['banner', 'banner_image'],
      ['backbmp', 'back_image'],
      ['stagefile', 'eyecatch_image'],
      ['preview', 'preview_music'],
      ['lnmode', 'ln_type'],
    ])('an empty %s takes %s out of the info of a bmson chart', async (key, field) => {
      const { [field]: removed, ...rest } = JSON.parse(await edit(bmson, 'bmson')).info;
      expect(removed).toBeDefined();
      expect(JSON.parse(await edit(bmson, 'bmson', key, '')).info).toEqual(rest);
    });

    test('ignores a value the parser would ignore', () => {
      const json = setMetadata(createEmptyJSON('bms'), 'rank', '2');
      expect(setMetadata(json, 'rank', 'easy')).toEqual(json);
    });

    test('leaves the unit of a rank and a TOTAL it did not set', () => {
      const json = createEmptyJSON('bmson');
      json.metadata.rank = { value: 1, unit: 'index' };
      json.metadata.total = { value: 300, unit: 'absolute' };
      for (const key of ['rank', 'total']) expect(setMetadata(json, key, 'easy').metadata).toEqual(json.metadata);
      expect(setMetadata(json, 'rank', '75').metadata.rank).toEqual({ value: 75, unit: 'percent' });
      expect(setMetadata(json, 'total', '260').metadata.total).toEqual({ value: 260, unit: 'absolute' });
      expect(setMetadata(setMetadata(json, 'total', ''), 'total', '260').metadata.total).toEqual({
        value: 260,
        unit: 'percent',
      });
    });

    test.each([
      { edit: ['WAV01', ''], above: ['#WAV01 a.wav'], below: '#WAV03 last.wav', plays: 'last.wav' },
      {
        edit: ['WAV02', 'new.wav'],
        above: ['#WAV01 a.wav', '#WAV03 first.wav'],
        below: '#WAV04 d.wav',
        plays: 'branch.wav',
      },
    ])('writes the sound a chart plays after an edit moved the #WAV line of a branch: $edit', (example) => {
      const { edit: change, above, below, plays } = example;
      const branch = ['#RANDOM 1', '#IF 1', '#WAV03 branch.wav', '#ENDIF', '#ENDRANDOM'];
      const json = parseBMS([...above, ...branch, below, '#00111:0103'].join('\n'));
      const resolved = resolveBMSControlFlow(setMetadata(json, change[0]!, change[1]!), { random: () => 0 });
      expect(resolved.resources.wav['03']).toBe(plays);
      expect(parseBMS(stringifyBMS(resolved)).resources.wav['03']).toBe(plays);
    });

    test('keeps a negative initial BPM that no command touched', async () => {
      expect(await edit(bms, 'bms')).toMatch(/^#BPM -150$/m);
    });

    test.each([
      ['title', 'new', { title: 'new' }],
      ['subtitle', 'new', { subtitle: 'new' }],
      ['artist', 'new', { artist: 'new' }],
      ['genre', 'new', { genre: 'new' }],
      ['bpm', '180', { init_bpm: 180 }],
      ['bpm', '-180', { init_bpm: 150 }],
      ['playlevel', '9', { level: 9 }],
      ['rank', '50', { judge_rank: 50 }],
      ['total', '300', { total: 300 }],
      ['lnmode', '2', { ln_type: 2 }],
      ['banner', 'new.png', { banner_image: 'new.png' }],
      ['backbmp', 'new.png', { back_image: 'new.png' }],
      ['stagefile', 'new.png', { eyecatch_image: 'new.png' }],
      ['preview', 'new.ogg', { preview_music: 'new.ogg' }],
    ])('sets %s to %s in the info of a bmson chart', async (key, value, info) => {
      expect(JSON.parse(await edit(bmson, 'bmson', key, value)).info).toMatchObject(info);
    });
  });

  test('editor: addNote/listNotes/deleteNote support normalization and fractional position comparison', () => {
    let json = createEmptyJSON('bms');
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

  test.each([
    ['of two lines', ['#00111:01', '#00111:02']],
    ['of a branch', ['#RANDOM 1', '#IF 1', '#00111:01', '#ENDIF', '#ENDRANDOM']],
  ])(
    'editor: a note added at the place of one %s is the one that plays, also from the written BMS',
    (_where, lines) => {
      const json = addNote(
        parseBMS(['#BPM 120', '#WAV01 a.wav', '#WAV02 b.wav', '#WAV03 c.wav', ...lines].join('\n')),
        {
          measure: 1,
          channel: '11',
          positionNumerator: 0,
          positionDenominator: 1,
          value: '03',
        },
      );
      for (const chart of [json, parseBMS(stringifyBMS(json))]) {
        const { notes } = resolveChart(resolveBMSControlFlow(chart, { random: () => 0 }));
        expect(notes.map(({ event }) => event.value)).toEqual(['03']);
      }
    },
  );

  test('editor: a mine added at the place of another leaves the first one, and a lone note gets no line order', () => {
    const place = { measure: 1, positionNumerator: 0, positionDenominator: 1 };
    const json = parseBMS(['#BPM 120', '#001D1:05', '#001D1:06', '#00112:01'].join('\n'));
    const added = addNote(addNote(json, { ...place, channel: 'D1', value: '07' }), {
      ...place,
      channel: '12',
      value: '02',
    });
    expect(resolveChart(added).mines.map(({ event }) => event.value)).toEqual(['05']);
    expect(added.events.filter(({ value }) => value === '07' || value === '02')).toEqual([
      expect.not.objectContaining({ bmsLineOrder: expect.anything() }),
      expect.not.objectContaining({ bmsLineOrder: expect.anything() }),
    ]);
  });

  test('editor: normalizes incomplete JSON to defaults during operations', () => {
    const broken = {
      ...createEmptyJSON('bms'),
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

  test.each<[string, Record<string, unknown>]>([
    ['resources', { resources: {} }],
    ['preservation', { preservation: undefined }],
    ['the formats of preservation', { preservation: {} }],
    ['the lists of preservation', { preservation: { bms: {}, bmson: {} } }],
    ['measures and events', { measures: undefined, events: undefined }],
    ['extras and a BPM to start at', { metadata: { bpm: 0 } }],
  ])('editor: an edit of a chart without %s gives it what a new chart has', (_missing, fields) => {
    const incomplete = { ...createEmptyJSON('bms'), ...fields } as unknown as BeMusicJSON;
    expect(setMetadata(incomplete, 'genre', 'TEST')).toEqual(setMetadata(createEmptyJSON('bms'), 'genre', 'TEST'));
  });

  test('editor: saveJSONFile puts the notes of a chart built by hand in order and gives it a BPM', async () => {
    const tempDir = await mkdtemp(resolve(tmpdir(), 'bms-editor-test-'));
    try {
      const json = createEmptyJSON('bms');
      json.metadata.bpm = 0;
      json.events.push(
        { measure: 1, channel: '11', position: [0, 1], value: '02' },
        { measure: 0, channel: '11', position: [0, 1], value: '01' },
      );

      const path = resolve(tempDir, 'chart.json');
      await saveJSONFile(path, json);
      const saved = JSON.parse(await readFile(path, 'utf8')) as BeMusicJSON;

      expect(saved.events.map((event) => event.value)).toEqual(['01', '02']);
      expect(saved.metadata.bpm).toBe(130);
      expect(json.events.map((event) => event.value)).toEqual(['02', '01']);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test('editor: every edit keeps what the tools have in the chart, and an export writes none of it', async () => {
    const editor = { sketch: { markers: [{ measure: 1, label: 'Intro' }] } };
    const place = { measure: 1, channel: '11', positionNumerator: 0, positionDenominator: 1 };
    let chart: BeMusicJSON = { ...createBlankJSON(), editor };
    chart = addNote(setMetadata(chart, 'title', 'Marked'), { ...place, value: '01' });
    expect(chart.editor).toEqual(editor);
    expect(deleteNote(chart, place).editor).toEqual(editor);

    const tempDir = await mkdtemp(resolve(tmpdir(), 'bms-editor-section-'));
    try {
      const [json, bms, bmson] = ['chart.json', 'out.bms', 'out.bmson'].map((name) => resolve(tempDir, name)) as [
        string,
        string,
        string,
      ];
      await saveJSONFile(json, chart);
      expect((await loadJSONFile(json)).editor).toEqual(editor);
      for (const path of [bms, bmson]) {
        await exportChart(path, chart);
        expect(await readFile(path, 'utf8')).not.toContain('Intro');
        expect(await importChart(path)).not.toHaveProperty('editor');
      }
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test('editor: listNotes lists the notes of one measure', () => {
    const json = createEmptyJSON('bms');
    json.events.push(
      { measure: 0, channel: '11', position: [0, 1], value: '01' },
      { measure: 1, channel: '11', position: [0, 1], value: '02' },
    );
    expect(listNotes(json, 1).map((event) => event.value)).toEqual(['02']);
    expect(listNotes(json, 2)).toEqual([]);
  });

  test('editor: listNotes lists copies in play order and leaves the chart as it is', () => {
    const json = createEmptyJSON('bms');
    json.events.push(
      { measure: 1, channel: '11', position: [1, 2], value: '03' },
      { measure: 1, channel: '11', position: [0, 1], value: '02', bmson: { l: 240 } },
      { measure: 0, channel: '11', position: [0, 1], value: '01' },
    );
    const before = structuredClone(json);

    const all = listNotes(json);
    const ofMeasure = listNotes(json, 1);
    expect(all.map((event) => event.value)).toEqual(['01', '02', '03']);
    expect(ofMeasure).toEqual(all.slice(1));

    all[0]!.value = 'ZZ';
    expect(all[2]!.position).not.toBe(json.events[0]!.position);
    ofMeasure[0]!.bmson!.l = 1;
    expect(json).toStrictEqual(before);
  });

  test('editor: saveJSONFile/loadJSONFile round-trip chart files', async () => {
    const tempDir = await mkdtemp(resolve(tmpdir(), 'bms-editor-test-'));
    try {
      let json = createEmptyJSON('bms');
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

      expect(loaded.sourceFormat).toBe('bms');
      expect(loaded.events).toHaveLength(1);
      const text = await readFile(path, 'utf8');
      expect(text.endsWith('\n')).toBe(true);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test('editor: a long note added to a blank chart stays one in the saved JSON and in both exports', async () => {
    const tempDir = await mkdtemp(resolve(tmpdir(), 'bms-editor-long-note-'));
    try {
      let json = setMetadata(createBlankJSON(), 'wav01', 'a.wav');
      for (const measure of [1, 2])
        json = addNote(json, { measure, channel: '53', positionNumerator: 0, positionDenominator: 1, value: '01' });

      const jsonPath = resolve(tempDir, 'chart.json');
      await saveJSONFile(jsonPath, json);
      const paths = [jsonPath, resolve(tempDir, 'out.bms'), resolve(tempDir, 'out.bmson')];
      for (const path of paths.slice(1)) await exportChart(path, await loadJSONFile(jsonPath));

      for (const path of paths) {
        const { notes } = resolveChart(await importChart(path));
        expect(notes.map(({ kind, channel, beat, endBeat }) => ({ kind, channel, beat, endBeat }))).toEqual([
          { kind: 'ln', channel: '13', beat: 4, endBeat: 8 },
        ]);
      }
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test('editor: exportChart outputs .bms and .bmson', async () => {
    const tempDir = await mkdtemp(resolve(tmpdir(), 'bms-editor-export-'));
    try {
      let json = createEmptyJSON('bms');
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

  test('editor: an export names what the written file loses, from the API and on the command line', async () => {
    const tempDir = await mkdtemp(resolve(tmpdir(), 'bms-editor-export-losses-'));
    try {
      const json = createEmptyJSON('bms');
      json.metadata.comment = 'Only BMS has this';
      const [jsonPath, bmsPath, bmsonPath] = ['in.json', 'out.bms', 'out.bmson'].map((name) => resolve(tempDir, name));
      const reported: string[] = [];
      const onDiagnostic = ({ code, message }: { code: string; message: string }) =>
        void reported.push(`${code}: ${message}`);
      await exportChart(bmsPath!, json, { onDiagnostic });
      expect(reported).toEqual([]);
      await exportChart(bmsonPath!, json, { onDiagnostic });
      expect(reported).toEqual([expect.stringMatching(/^metadata: #COMMENT: bmson cannot hold this/u)]);

      await saveJSONFile(jsonPath!, json);
      const run = (cli: string, ...args: string[]) =>
        spawnSync(process.execPath, ['--conditions=source', resolve(import.meta.dirname, cli), ...args], {
          encoding: 'utf8',
        });
      const warning = `Warning (${reported[0]!.replace(': ', '): ')}\n`;
      const editor = run('cli.ts', 'export', jsonPath!, bmsonPath!);
      expect([editor.status, editor.stderr]).toEqual([0, warning]);
      const writer = run('../../chart-writer/src/cli.ts', jsonPath!, bmsonPath!, '--format', 'bmson');
      expect([writer.status, writer.stderr]).toEqual([0, warning]);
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
