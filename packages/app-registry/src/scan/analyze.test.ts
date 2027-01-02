import { computeChartFingerprint } from '@be-music/chart-model';
import { parseBMSBytes } from '@be-music/chart-parser/core';
import { md5HexOfBytes, sha256HexOfBytes } from '@be-music/shared-utils/hash';
import { describe, expect, test } from 'vite-plus/test';
import {
  analyzeDraftFiles,
  caseInsensitiveLookup,
  chartFormatOf,
  chartPathsForContainer,
  chartPathsToRead,
  fileRoleOf,
  MAX_CHART_BYTES,
  MAX_CHARTS,
  MAX_LARGE_CHART_BYTES,
  MAX_SCAN_CHART_BYTES,
  chartModeOf,
  chartStatsOf,
} from './analyze.ts';

const encode = (text: string) => new TextEncoder().encode(text);

function chartFile(path: string, text: string) {
  const bytes = encode(text);
  return { file: { path, size: bytes.length, sha256: sha256HexOfBytes(bytes) }, bytes };
}

function asset(path: string) {
  return { path, size: 4, sha256: '0'.repeat(64) };
}

const SEVEN_KEY = [
  '#TITLE Example',
  '#ARTIST Someone',
  '#BPM 150',
  '#WAV01 kick.wav',
  '#WAV02 Snare.WAV',
  '#WAV03 missing.wav',
  '#BMP01 bga.png',
  '#00111:01020300',
  '#00104:01',
  '#00118:01',
].join('\n');

describe('chartStatsOf', () => {
  test('measures the tempo range, the scored notes and when the last note ends', () => {
    const chart = parseBMSBytes(
      encode(['#BPM 150', '#BPM01 300', '#WAV01 a.wav', '#00111:01010100', '#00108:0001'].join('\n')),
    );
    const stats = chartStatsOf(chart, 'a.bms')!;
    expect(stats.bpmMin).toBe(150);
    expect(stats.bpmMax).toBe(300);
    expect(stats.notes).toBe(3);
    // Measure 1 starts after 1.6 s at 150 BPM; its third note is half a measure in.
    expect(stats.durationSeconds).toBeCloseTo(2.4, 6);
  });

  test('reports a chart of one tempo with that tempo at both ends', () => {
    const stats = chartStatsOf(parseBMSBytes(encode(SEVEN_KEY)), 'song/7key.bme')!;
    expect([stats.bpmMin, stats.bpmMax, stats.notes]).toEqual([150, 150, 4]);
  });

  test('measures the #DEFAULT branches of #CONDITIONAL blocks, and nothing a #RANDOM draw decides', () => {
    const plain = ['#BPM 240', '#WAV01 a.wav', '#00111:01010101', '#00211:01010101'];
    const block = [
      '#CONDITIONAL 4',
      '#WHEN MISS>=1',
      '#00411:01010101',
      '#DEFAULT',
      '#00418:0101',
      '#00951:01000001',
      '#ENDCONDITIONAL',
    ];
    const text = [...plain, ...block].join('\n');
    const chart = parseBMSBytes(encode(text));
    const stats = chartStatsOf(chart, 'a.bms')!;
    expect(stats.notes).toBe(11);
    expect(stats.durationSeconds).toBeCloseTo(9.75, 6);
    expect(chartModeOf(chart, 'a.bms')).toBe('7');

    const file = chartFile('a.bms', text);
    const report = analyzeDraftFiles({
      generation: 1,
      files: [file.file],
      chartBytes: new Map([[file.file.path, file.bytes]]),
    });
    expect(report.charts[0]).toMatchObject({ mode: '7', stats, features: ['random', 'long-notes'] });

    const drawn = parseBMSBytes(encode([...plain, '#RANDOM 1', '#IF 1', ...block, '#ENDIF', '#ENDRANDOM'].join('\n')));
    expect(chartStatsOf(drawn, 'a.bms')).toMatchObject({ notes: 8, durationSeconds: 2.75 });
    expect(chartModeOf(drawn, 'a.bms')).toBe('5');
  });
});

describe('analyzeDraftFiles', () => {
  test('identifies charts as the player does and resolves their assets with its rules', () => {
    const chart = chartFile('song/7key.bme', SEVEN_KEY);
    const report = analyzeDraftFiles({
      generation: 3,
      files: [chart.file, asset('song/kick.ogg'), asset('song/snare.wav'), asset('song/bga.png'), asset('readme.txt')],
      chartBytes: new Map([[chart.file.path, chart.bytes]]),
    });
    expect(report.files.map((file) => [file.path, file.role])).toEqual([
      ['readme.txt', 'other'],
      ['song/7key.bme', 'chart'],
      ['song/bga.png', 'image'],
      ['song/kick.ogg', 'audio'],
      ['song/snare.wav', 'audio'],
    ]);
    expect(report.charts).toEqual([
      {
        path: 'song/7key.bme',
        format: 'bme',
        sha256: chart.file.sha256,
        md5: md5HexOfBytes(chart.bytes),
        chartFingerprint: computeChartFingerprint(parseBMSBytes(chart.bytes), { chartPath: 'song/7key.bme' }),
        encoding: expect.any(String),
        mode: '7',
        title: 'Example',
        artist: 'Someone',
        bpm: 150,
        stats: {
          bpmMin: 150,
          bpmMax: 150,
          notes: expect.any(Number),
          durationSeconds: expect.any(Number),
          noteCountAlgorithm: 'be-music-unconditional-v0',
        },
        features: ['bga'],
        requiredCapabilities: ['bms', 'event-bga'],
        assetRefs: ['song/kick.ogg', 'song/snare.wav', 'song/bga.png'],
        missingAudio: ['missing.wav'],
        missingImages: [],
        resolutionComplete: false,
      },
    ]);
    // The only chart misses a sound, so nothing is left to deliver.
    expect(report.issues).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'missing-audio' }),
      expect.objectContaining({ severity: 'error', code: 'no-playable-charts' }),
    ]);
    expect(report.summary).toEqual({ files: 5, bytes: chart.file.size + 16, charts: 1, errors: 1, warnings: 1 });
    expect(report.generation).toBe(3);
  });

  test('delivers the sound an #EXWAV names and the #PREVIEW file', () => {
    const chart = chartFile(
      'song/a.bms',
      [
        '#TITLE Example',
        '#BPM 150',
        '#PATH_WAV sounds',
        '#PREVIEW preview.wav',
        '#WAV01 kick.wav',
        // A valid #EXWAV owns its slot: the player loads its file, not the slot's #WAV.
        '#WAV02 unused.wav',
        '#EXWAV02 pv 0 9000 Pitched.wav',
        '#EXWAV03 p 1000 gone.wav',
        // An #EXWAV without parameters is not one: the slot keeps its #WAV.
        '#WAV04 snare.wav',
        '#EXWAV04 broken',
        '#00111:01020304',
      ].join('\n'),
    );
    const files = [
      chart.file,
      // The preview is found the way the player finds a sound: under #PATH_WAV, in another codec.
      ...['song/sounds/kick.wav', 'song/sounds/pitched.ogg', 'song/sounds/snare.wav', 'song/sounds/unused.wav'].map(
        asset,
      ),
      asset('song/sounds/preview.ogg'),
    ];
    const report = analyzeDraftFiles({ generation: 1, files, chartBytes: new Map([[chart.file.path, chart.bytes]]) });
    expect(report.charts[0]!.assetRefs).toEqual([
      'song/sounds/kick.wav',
      'song/sounds/pitched.ogg',
      'song/sounds/snare.wav',
      'song/sounds/preview.ogg',
    ]);
    expect(report.charts[0]!.missingAudio).toEqual(['gone.wav']);
  });

  test('reports a missing sound only when an object plays it, in any #RANDOM branch', () => {
    const lines = ['#TITLE Song', '#BPM 150', '#WAV01 kick.wav', '#WAV02 removed.wav', '#00111:01'];
    const branch = (object: string) => ['#RANDOM 2', '#IF 2', object, '#ENDIF', '#ENDRANDOM'];
    const charts = [
      chartFile('a-unused.bms', lines.join('\n')),
      // A landmine's value is its damage, not a sound.
      chartFile('b-landmine.bms', [...lines, '#001D1:02'].join('\n')),
      chartFile('c-bgm.bms', [...lines, '#00101:02'].join('\n')),
      chartFile('d-invisible.bms', [...lines, '#00131:02'].join('\n')),
      chartFile('e-branch.bms', [...lines, ...branch('#00112:02')].join('\n')),
      chartFile('f-other-branch.bms', [...lines, ...branch('#00112:01')].join('\n')),
    ];
    const report = analyzeDraftFiles({
      generation: 1,
      files: [...charts.map(({ file }) => file), asset('kick.wav')],
      chartBytes: new Map(charts.map(({ file, bytes }) => [file.path, bytes])),
    });
    expect(report.charts.map((chart) => [chart.path, chart.missingAudio, chart.resolutionComplete])).toEqual([
      ['a-unused.bms', [], true],
      ['b-landmine.bms', [], true],
      ['c-bgm.bms', ['removed.wav'], false],
      ['d-invisible.bms', ['removed.wav'], false],
      ['e-branch.bms', ['removed.wav'], false],
      ['f-other-branch.bms', [], true],
    ]);
    expect(report.issues.map((issue) => [issue.code, issue.path])).toEqual([
      ['missing-audio', 'c-bgm.bms'],
      ['missing-audio', 'd-invisible.bms'],
      ['missing-audio', 'e-branch.bms'],
    ]);
  });

  describe('files that only a control-flow branch names', () => {
    const analyze = (path: string, lines: string[], assets: string[]) => {
      const { file, bytes } = chartFile(path, ['#TITLE Song', '#BPM 150', '#WAV01 k.wav', ...lines].join('\n'));
      const files = [file, ...['k.wav', ...assets].map(asset)];
      return analyzeDraftFiles({ generation: 1, files, chartBytes: new Map([[path, bytes]]) }).charts[0]!;
    };

    test('delivers and checks the sounds of every #RANDOM branch', () => {
      const branches = ['#IF 1', '#WAV02 x.wav', '#00112:02', '#ENDIF', '#IF 2', '#WAV03 gone.wav', '#00112:03'];
      const chart = analyze('a.bms', ['#RANDOM 2', ...branches, '#ENDIF', '#ENDRANDOM'], ['x.wav']);
      expect(chart.assetRefs).toEqual(['k.wav', 'x.wav']);
      expect(chart.missingAudio).toEqual(['gone.wav']);
      expect(chart.resolutionComplete).toBe(false);
    });

    test('reads each file that branches give one slot, for an object outside them', () => {
      const branches = ['#CASE 1', '#WAV02 a.wav', '#SKIP', '#CASE 2', '#EXWAV02 f 22050 b.wav', '#SKIP'];
      const lines = ['#SWITCH 2', ...branches, '#DEF', '#WAV02 gone.wav', '#ENDSW', '#00111:02'];
      const chart = analyze('a.bms', lines, ['a.wav', 'b.wav']);
      expect(chart.assetRefs).toEqual(['k.wav', 'a.wav', 'b.wav']);
      expect(chart.missingAudio).toEqual(['gone.wav']);
      expect(chart.features).toContain('exwav-frequency');
    });

    test('reports no definition that no object plays, or that no play applies', () => {
      const random = ['#RANDOM 2', '#IF 1', '#WAV02 unused.wav', '#WAV03 old.wav', '#ENDIF', '#ENDRANDOM'];
      const conditional = ['#CONDITIONAL 1', '#WHEN MISS>=1', '#WAV04 when.wav', '#DEFAULT', '#WAV04 default.wav'];
      const lines = [...random, '#WAV03 new.wav', ...conditional, '#ENDCONDITIONAL', '#00111:0304'];
      const chart = analyze('a.bms', lines, ['new.wav', 'default.wav', 'old.wav']);
      expect(chart.assetRefs).toEqual(['k.wav', 'new.wav', 'default.wav']);
      expect(chart.missingAudio).toEqual([]);
      expect(chart.resolutionComplete).toBe(true);
    });

    test('keeps the case of a #BASE 62 slot', () => {
      const lines = ['#BASE 62', '#RANDOM 2', '#IF 1', '#WAV0a low.wav', '#WAV0A up.wav', '#00112:0a', '#ENDIF'];
      const chart = analyze('a.bms', lines, []);
      expect(chart.missingAudio).toEqual(['low.wav']);
    });

    test('delivers the images and the video, and reports missing ones', () => {
      const images = ['#BMP01 bga.png', '#BMP02 gone.png', '#STAGEFILE stage.png', '#MOVIE movie.mp4', '#00104:01'];
      const lines = ['#RANDOM 2', '#IF 1', ...images, '#ENDIF', '#ENDRANDOM'];
      const chart = analyze('a.bms', lines, ['bga.png', 'stage.png', 'movie.mp4']);
      expect(chart.assetRefs).toEqual(['k.wav', 'bga.png', 'movie.mp4', 'stage.png']);
      expect(chart.missingImages).toEqual(['gone.png']);
      expect(chart.features).toContain('bga');
      expect(chart.requiredCapabilities).toContain('event-bga');
    });
  });

  test('reads a .bmc as BMS and a .bmd in base 62, delivering the SoundFont instead of its synthesizer sounds', () => {
    const bmc = chartFile('song/a.bmc', ['#TITLE Extended', '#BPM 150', '#WAV01 kick.wav', '#00111:01'].join('\n'));
    const bmd = chartFile(
      'song/b.bmd',
      [
        '#TITLE Synth',
        '#BPM 150',
        '#SOUNDFONT Fonts/Piano.sf2',
        '#WAV01 P0 N60 V100 G48',
        '#WAV02 P0 N60 V100 G96 A32',
        '#WAV03 D N38 V127',
        // Base 62 without #BASE 62: `0a` and `0A` are two slots.
        '#WAV0a kick.wav',
        '#WAV0A snare.wav',
        '#00111:010a0A00',
      ].join('\n'),
    );
    const files = [bmc.file, bmd.file, asset('song/kick.wav'), asset('song/snare.wav'), asset('song/fonts/piano.SF2')];
    const report = analyzeDraftFiles({
      generation: 1,
      files,
      chartBytes: new Map([
        [bmc.file.path, bmc.bytes],
        [bmd.file.path, bmd.bytes],
      ]),
    });
    const [first, second] = report.charts;
    expect(first).toMatchObject({ format: 'bmc', title: 'Extended', assetRefs: ['song/kick.wav'] });
    expect(first!.soundFontPath).toBeUndefined();
    expect(second).toMatchObject({
      format: 'bmd',
      soundFontPath: 'song/fonts/piano.SF2',
      soundFontNotes: ['D B0 N38 V127', 'P0 B0 N60 V100'],
      missingAudio: [],
      resolutionComplete: true,
    });
    expect(second!.assetRefs).toEqual(['song/kick.wav', 'song/snare.wav', 'song/fonts/piano.SF2']);
    expect(report.issues).toEqual([]);
  });

  test('delivers a chart’s MIDI file and its whole SoundFont, and warns of one that resolves to no file', () => {
    const lines = ['#TITLE Song', '#BPM 150', '#MIDIFILE Song.MID', '#WAV01 kick.wav', '#00111:01'];
    const named = chartFile('song/a.bms', [...lines, '#SOUNDFONT own.sf2'].join('\n'));
    const missing = chartFile('other/b.bms', [...lines, '#SOUNDFONT own.sf2'].join('\n'));
    const synth = chartFile('song/c.bmd', [...lines, '#SOUNDFONT own.sf2', '#WAV02 P0 N60', '#00112:02'].join('\n'));
    const charts = [named, missing, synth];
    const report = analyzeDraftFiles({
      generation: 1,
      files: [
        ...charts.map(({ file }) => file),
        ...['song/song.mid', 'song/own.sf2', 'song/kick.wav', 'other/kick.wav', 'other/own.sf2'].map((path) =>
          asset(path),
        ),
      ],
      chartBytes: new Map(charts.map(({ file, bytes }) => [file.path, bytes])),
    });
    const [other, first, bmd] = report.charts;
    for (const chart of [first, bmd]) {
      expect(chart!.assetRefs).toEqual(['song/kick.wav', 'song/song.mid', 'song/own.sf2']);
      expect(chart).toMatchObject({ soundFontPath: 'song/own.sf2', resolutionComplete: true });
      expect(chart!.soundFontNotes).toBeUndefined();
    }
    // Nothing plays the font of a chart whose MIDI file is missing.
    expect(other).toMatchObject({ path: 'other/b.bms', assetRefs: ['other/kick.wav'], resolutionComplete: true });
    expect(report.issues).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'missing-midi', path: 'other/b.bms' }),
    ]);
  });

  test.each(['#VIDEOFILE', '#MOVIE'])(
    'delivers the video a %s names, and warns of one that resolves to no file',
    (command) => {
      const lines = ['#TITLE Song', '#BPM 150', `${command} Opening.AVI`, '#WAV01 kick.wav', '#00111:01'];
      const charts = ['song/a.bms', 'other/b.bms'].map((path) => chartFile(path, lines.join('\n')));
      const report = analyzeDraftFiles({
        generation: 1,
        files: [
          ...charts.map(({ file }) => file),
          ...['song/opening.mp4', 'song/kick.wav', 'other/kick.wav'].map((path) => asset(path)),
        ],
        chartBytes: new Map(charts.map(({ file, bytes }) => [file.path, bytes])),
      });
      const [other, first] = report.charts;
      expect(first).toMatchObject({
        assetRefs: ['song/kick.wav', 'song/opening.mp4'],
        features: ['bga'],
        requiredCapabilities: ['bms'],
        missingImages: [],
      });
      expect(other).toMatchObject({ assetRefs: ['other/kick.wav'], missingImages: ['Opening.AVI'] });
    },
  );

  test('warns of a .bmd SoundFont that resolves to no file, and ignores one a chart without definitions names', () => {
    const named = chartFile(
      'song/a.bmd',
      ['#TITLE Synth', '#BPM 150', '#SOUNDFONT gone.sf2', '#WAV01 P0 N60', '#00111:01'].join('\n'),
    );
    const unused = chartFile(
      'song/b.bmd',
      ['#TITLE Files', '#BPM 150', '#SOUNDFONT font.sf2', '#WAV01 kick.wav', '#00111:01'].join('\n'),
    );
    const report = analyzeDraftFiles({
      generation: 1,
      files: [named.file, unused.file, asset('song/kick.wav'), asset('song/font.sf2')],
      chartBytes: new Map([
        [named.file.path, named.bytes],
        [unused.file.path, unused.bytes],
      ]),
    });
    expect(report.charts[0]).toMatchObject({ assetRefs: [], resolutionComplete: true });
    expect(report.charts[0]!.soundFontPath).toBeUndefined();
    expect(report.charts[0]!.soundFontNotes).toBeUndefined();
    expect(report.charts[1]!.assetRefs).toEqual(['song/kick.wav']);
    expect(report.issues).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'missing-soundfont', path: 'song/a.bmd' }),
    ]);
  });

  test('delivers the preview a bmson names, and leaves out a preview that resolves to no file', () => {
    const bmson = chartFile(
      'song/a.bmson',
      JSON.stringify({
        version: '1.0.0',
        info: { title: 'Example', init_bpm: 150, mode_hint: 'beat-7k', resolution: 240, preview_music: 'pv.ogg' },
        sound_channels: [{ name: 'kick.wav', notes: [{ x: 1, y: 0, l: 0, c: false }] }],
      }),
    );
    const bms = chartFile(
      'song/b.bms',
      ['#TITLE B', '#BPM 150', '#PREVIEW nowhere.wav', '#WAV01 kick.wav', '#00111:01'].join('\n'),
    );
    const files = [bmson.file, bms.file, asset('song/kick.wav'), asset('song/pv.ogg')];
    const report = analyzeDraftFiles({
      generation: 1,
      files,
      chartBytes: new Map([
        [bmson.file.path, bmson.bytes],
        [bms.file.path, bms.bytes],
      ]),
    });
    expect(report.charts.map((chart) => [chart.path, chart.assetRefs, chart.missingAudio])).toEqual([
      ['song/a.bmson', ['song/kick.wav', 'song/pv.ogg'], []],
      ['song/b.bms', ['song/kick.wav'], []],
    ]);
    expect(report.issues).toEqual([]);
  });

  test('reports a draft without charts, unreadable or oversized charts and LRX as such', () => {
    expect(analyzeDraftFiles({ generation: 1, files: [asset('a.wav')], chartBytes: new Map() }).issues).toEqual([
      expect.objectContaining({ severity: 'error', code: 'no-charts' }),
    ]);
    const broken = chartFile('broken.bmson', '{ not json');
    const report = analyzeDraftFiles({
      generation: 1,
      files: [broken.file, { path: 'huge.bms', size: 9 * 1024 * 1024, sha256: '1'.repeat(64) }, asset('x.lrs')],
      chartBytes: new Map([[broken.file.path, broken.bytes]]),
    });
    expect(report.issues.map((issue) => [issue.code, issue.severity])).toEqual([
      ['chart-unreadable', 'error'],
      ['chart-too-large', 'error'],
      ['unsupported-chart-format', 'warning'],
    ]);
    expect(report.summary.errors).toBe(2);
  });

  test('takes no metadata of macOS for a chart, a sound or an image', () => {
    const chart = chartFile('song/7key.bme', SEVEN_KEY);
    const files = [chart.file, asset('song/._7key.bme'), asset('song/._kick.wav'), asset('__MACOSX/song/a.bms')];
    expect([...chartPathsToRead(files)]).toEqual(['song/7key.bme']);
    const report = analyzeDraftFiles({
      generation: 1,
      files,
      chartBytes: new Map([[chart.file.path, chart.bytes]]),
    });
    expect(report.charts.map(({ path }) => path)).toEqual(['song/7key.bme']);
    expect(report.files.filter(({ role }) => role === 'other')).toHaveLength(3);
    expect(report.issues.map(({ code }) => code)).not.toContain('chart-too-large');
    const only = analyzeDraftFiles({ generation: 1, files: files.slice(1), chartBytes: new Map() });
    expect(only.issues.map(({ code }) => code)).toEqual(['no-charts']);
  });

  test('refuses chart bytes that do not match their hash, and caps the chart count', () => {
    const chart = chartFile('a.bms', '#TITLE A');
    expect(() =>
      analyzeDraftFiles({
        generation: 1,
        files: [{ ...chart.file, sha256: '0'.repeat(64) }],
        chartBytes: new Map([[chart.file.path, chart.bytes]]),
      }),
    ).toThrow('do not match');
    const files = Array.from({ length: MAX_CHARTS + 1 }, (_, index) => chartFile(`c${index}.bms`, `#TITLE ${index}`));
    const report = analyzeDraftFiles({
      generation: 1,
      files: files.map((entry) => entry.file),
      chartBytes: new Map(files.map((entry) => [entry.file.path, entry.bytes])),
    });
    expect(report.charts).toHaveLength(MAX_CHARTS);
    expect(report.issues[0]).toMatchObject({ code: 'too-many-charts', severity: 'error' });
  });

  test('tells PMS from BME nine-key and marks double play', () => {
    const pms = chartFile('p.pms', '#TITLE P\n#00111:01\n#00112:01\n#00113:01\n#00114:01\n#00115:01\n#00122:01');
    const dp = chartFile('d.bms', '#TITLE D\n#00118:01\n#00128:01');
    const report = analyzeDraftFiles({
      generation: 1,
      files: [pms.file, dp.file],
      chartBytes: new Map([
        [pms.file.path, pms.bytes],
        [dp.file.path, dp.bytes],
      ]),
    });
    const byPath = new Map(report.charts.map((chart) => [chart.path, chart]));
    expect(byPath.get('p.pms')?.mode).toBe('9-pms');
    expect(byPath.get('d.bms')).toMatchObject({
      mode: '14',
      features: ['double-play'],
      requiredCapabilities: ['bms', 'dp'],
    });
  });

  test('marks a chart that plays a sound at a frequency of its own', () => {
    const pitched = chartFile('f.bms', '#TITLE F\n#EXWAV01 f 22050 kick.wav\n#00111:01');
    const panned = chartFile('p.bms', '#TITLE P\n#EXWAV01 p 5000 kick.wav\n#00111:01');
    const report = analyzeDraftFiles({
      generation: 1,
      files: [pitched.file, panned.file],
      chartBytes: new Map([
        [pitched.file.path, pitched.bytes],
        [panned.file.path, panned.bytes],
      ]),
    });
    const byPath = new Map(report.charts.map((chart) => [chart.path, chart]));
    expect(byPath.get('f.bms')?.features).toEqual(['exwav-frequency']);
    expect(byPath.get('p.bms')?.features).toEqual([]);
  });
});

describe('file helpers', () => {
  test('classify paths by extension, case-insensitively', () => {
    expect(chartFormatOf('A/B.BMSON')).toBe('bmson');
    expect(chartFormatOf('a.MBM')).toBe('mbm');
    expect(chartFormatOf('a.BMC')).toBe('bmc');
    expect(chartFormatOf('a.bmd')).toBe('bmd');
    expect(fileRoleOf('a.bmd')).toBe('chart');
    expect(chartFormatOf('x.lrs')).toBeUndefined();
    expect(fileRoleOf('x.lrs')).toBe('chart');
    expect(fileRoleOf('movie.WMV')).toBe('video');
    expect(fileRoleOf('.wav')).toBe('other');
  });

  test('look paths up without case, keeping the first spelling', () => {
    const lookup = caseInsensitiveLookup(['Song/Kick.WAV', 'song/kick.wav']);
    expect(lookup('song\\KICK.wav')).toBe('Song/Kick.WAV');
    expect(lookup('nothing')).toBeUndefined();
    expect(caseInsensitiveLookup(['音/ドラム.wav'])('音/ト\u3099ラム.WAV')).toBe('音/ドラム.wav');
  });
});

describe('chartPathsToRead', () => {
  test('reads charts only, in path order, up to the chart count', () => {
    const files = [
      { path: 'b.bms', size: 10 },
      { path: 'kick.wav', size: 10 },
      { path: 'a.bme', size: 10 },
      ...Array.from({ length: MAX_CHARTS }, (_, index) => ({
        path: `z/${String(index).padStart(3, '0')}.bms`,
        size: 1,
      })),
    ];
    const paths = chartPathsToRead(files);
    expect(paths.size).toBe(MAX_CHARTS);
    expect(paths.has('a.bme') && paths.has('b.bms')).toBe(true);
    expect(paths.has('kick.wav')).toBe(false);
    expect(paths.has(`z/${MAX_CHARTS - 1}.bms`)).toBe(false);
  });

  test('leaves out a chart over the file limit and stops at the total the scan holds', () => {
    const count = Math.floor(MAX_SCAN_CHART_BYTES / MAX_CHART_BYTES);
    const files = [
      { path: '0-huge.bms', size: MAX_CHART_BYTES + 1 },
      ...Array.from({ length: count + 1 }, (_, index) => ({ path: `${index + 1}.bms`, size: MAX_CHART_BYTES })),
      { path: 'small.bms', size: 1 },
    ];
    const paths = chartPathsToRead(files);
    expect(paths.has('0-huge.bms')).toBe(false);
    expect(paths.size).toBe(count + (MAX_SCAN_CHART_BYTES % MAX_CHART_BYTES === 0 ? 0 : 1));
    expect(paths.has(`${count + 1}.bms`)).toBe(false);
  });

  test('leaves the charts it does not read to the Container, up to its own limit', () => {
    const files = [
      { path: 'a.bms', size: 10 },
      { path: 'b.bms', size: MAX_CHART_BYTES + 1 },
      { path: 'c.bms', size: MAX_LARGE_CHART_BYTES },
      { path: 'd.bms', size: MAX_LARGE_CHART_BYTES + 1 },
      { path: 'e.lrs', size: MAX_CHART_BYTES + 1 },
      { path: 'f.wav', size: MAX_CHART_BYTES + 1 },
    ];
    expect(chartPathsForContainer(files, chartPathsToRead(files))).toEqual(['b.bms', 'c.bms']);
  });

  test('takes what the Container made of a chart, and reports one over its limit', () => {
    const { file, bytes } = chartFile('a.bms', SEVEN_KEY);
    const [chart] = analyzeDraftFiles({
      generation: 1,
      files: [file],
      chartBytes: new Map([[file.path, bytes]]),
    }).charts;
    const issue = { severity: 'warning' as const, code: 'missing-title' as const, path: 'a.bms', message: 'x' };
    const report = analyzeDraftFiles({
      generation: 1,
      files: [file, { path: 'b.bms', size: MAX_LARGE_CHART_BYTES + 1, sha256: 'x' }],
      chartBytes: new Map(),
      analyzed: new Map([['a.bms', { chart: chart!, issues: [issue] }]]),
    });
    expect(report.charts).toEqual([chart]);
    expect(report.issues).toEqual([
      issue,
      expect.objectContaining({
        code: 'chart-too-large',
        path: 'b.bms',
        message: expect.stringContaining(String(MAX_LARGE_CHART_BYTES)),
      }),
      expect.objectContaining({ code: 'no-playable-charts' }),
    ]);
  });

  test('a chart left unread is reported, not analyzed', () => {
    const report = analyzeDraftFiles({
      generation: 1,
      files: [{ path: 'a.bms', size: 10, sha256: 'x' }],
      chartBytes: new Map(),
    });
    expect(report.issues).toEqual([
      expect.objectContaining({ code: 'chart-too-large', message: expect.stringContaining('together') }),
    ]);
  });
});

test.each(['bmc', 'bmd'])(
  'Registry scan and file identification agree on path-dependent %s pedal charts',
  async (extension) => {
    const { identifyChartFile } = await import('../charts/identify.ts');
    const fingerprints = new Set<string>();
    const hashes = new Set<string>();
    for (const dir of ['FP', 'normal']) {
      const chart = chartFile(
        dir + '/song.' + extension,
        '#TITLE Test\n#BPM 120\n#WAV01 tap.wav\n#00111:01\n#00217:01',
      );
      const { file, bytes } = chart;
      const report = analyzeDraftFiles({
        generation: 1,
        files: [file, asset(dir + '/tap.wav')],
        chartBytes: new Map([[file.path, bytes]]),
      });
      const scanned = report.charts[0]!;
      expect(identifyChartFile(file.path, bytes)).toMatchObject({
        identity: { chartFingerprint: scanned.chartFingerprint, sha256: file.sha256 },
      });
      fingerprints.add(scanned.chartFingerprint);
      hashes.add(file.sha256);
    }
    expect(fingerprints.size).toBe(2);
    expect(hashes.size).toBe(1);
  },
);
