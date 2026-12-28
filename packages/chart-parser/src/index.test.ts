import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vite-plus/test';
import { BMS_JSON_FORMAT, type BeMusicEvent } from '../../chart-source/src/index.ts';
import {
  decodeBMSText,
  decodeUTF8Text,
  parseBmson,
  parseChart,
  parseChartFile,
  resolveBMSControlFlow,
  resolveBMSControlFlowWithDraws,
} from './index.ts';
import { drawRandomOutcomes, resolveChart } from '../../chart-model/src/index.ts';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const unifiedBMSChartPath = resolve(rootDir, 'test/fixtures/four-measure-command-combo-test.bms');
describe('parser', () => {
  test('BMS: parses measure length, BPM, STOP, and BGA channels', async () => {
    const json = await parseChartFile(unifiedBMSChartPath);

    expect(json.sourceFormat).toBe('bms');
    expect(json.metadata.title).toBe('Four-Measure Command Combo Test');
    expect(json.resources.bpm['01']).toBe(96);
    expect(json.resources.stop['01']).toBe(48);
    expect(json.measures).toContainEqual({ index: 4, length: 0.75 });
    expect(json.events.some((event) => event.channel === '04' && event.value === '01')).toBe(true);
    expect(json.events.some((event) => event.channel === '07' && event.value === '02')).toBe(true);
    expect(json.events.some((event) => event.channel === '0A' && event.value === '01')).toBe(true);
    expect(json.events.some((event) => event.channel === 'SC' && event.value === '01')).toBe(true);
    expect(json.events.some((event) => event.channel === '11' && event.value === '01')).toBe(true);
  });

  test('BMS: LN test fixtures cover modes 1/2/3 with matching chart data but distinct #LNMODE', async () => {
    // Each fixture defines `#LNMODE` and the same LN test pattern (count-in tap on measure 0,
    // 2-beat LN on measure 1 channel 11, 3-beat LN on measure 2 channel 13, parallel LNs on
    // measure 3, 7-key extension LNs on measure 4, follow-up tap on measure 5). The three
    // files differ ONLY in `#LNMODE` so renderers / engines can be exercised on each mode
    // with a known-good baseline.
    const fixtures: ReadonlyArray<{ path: string; expectedMode: number; expectedTitle: string }> = [
      { path: 'test/fixtures/ln-mode-1-long-note.bms', expectedMode: 1, expectedTitle: 'LN Mode 1 Test (LN)' },
      { path: 'test/fixtures/ln-mode-2-charge-note.bms', expectedMode: 2, expectedTitle: 'LN Mode 2 Test (CN)' },
      {
        path: 'test/fixtures/ln-mode-3-hell-charge-note.bms',
        expectedMode: 3,
        expectedTitle: 'LN Mode 3 Test (HCN)',
      },
    ];
    for (const { path, expectedMode, expectedTitle } of fixtures) {
      const json = await parseChartFile(resolve(rootDir, path));
      expect(json.metadata.title).toBe(expectedTitle);
      expect(json.bms.lnMode).toBe(expectedMode);
      expect(json.bms.lnObjs).toContain('ZZ');
      // Each fixture has measure 1 channel 11 with a head (value '01') AND a tail (LNOBJ
      // marker 'ZZ') — verifies the LN spans correctly survive parsing.
      const measure1Ch11 = json.events.filter((e) => e.measure === 1 && e.channel === '11');
      expect(measure1Ch11.some((e) => e.value === '01')).toBe(true);
      expect(measure1Ch11.some((e) => e.value === 'ZZ')).toBe(true);
    }
  });

  test('BMS: 9-key POPN LN fixture authors all 9 lanes with #PLAYER 3', async () => {
    // Verifies the `.bme`-style POPN-9 LN fixture parses with player=3 (the POPN marker) and
    // surfaces LN events on every 9-key channel 11..19. This is the chart the renderer's
    // 9-key `chartVariant` + key-binding stack consumes in manual-play test scenarios.
    const json = await parseChartFile(resolve(rootDir, 'test/fixtures/ln-9key-popn.bms'));
    expect(json.metadata.title).toBe('LN 9-key Test (POPN)');
    expect(json.bms.player).toBe(3);
    expect(json.bms.lnObjs).toContain('ZZ');
    // Each POPN-9 lane (channels 11..19) appears at least once in events — confirms the
    // measure-4 "all 9 lanes at once" pattern survives the parser.
    const lanes = ['11', '12', '13', '14', '15', '16', '17', '18', '19'];
    for (const channel of lanes) {
      expect(json.events.some((e) => e.channel === channel)).toBe(true);
    }
  });

  test('BMS: 24-key / 48-key keyboard fixtures author the extended lane channels', async () => {
    // The keyboard-mode fixtures are the chart-side half of 24 KEY SP / 48 KEY DP support: they exercise the
    // extended `1A..1O` / `2A..2O` columns end to end (taps, `#LNOBJ` long notes, landmines on `DX` / `EX`).
    const lanes = '123456789ABCDEFGHIJKLMNO'.split('');

    const sp = await parseChartFile(resolve(rootDir, 'test/fixtures/24key-keyboard-sp.bme'));
    expect(sp.metadata.title).toBe('24 KEY Keyboard Test (SP)');
    expect(sp.bms.player).toBe(1);
    expect(sp.bms.lnObjs).toContain('ZZ');
    for (const lane of lanes) {
      expect(sp.events.some((event) => event.channel === `1${lane}`)).toBe(true);
    }
    expect(sp.events.some((event) => event.channel.startsWith('2'))).toBe(false);
    expect(sp.events.some((event) => event.channel.startsWith('D'))).toBe(true);

    // `#PLAYER 3` on the DP fixture doubles as the regression guard for "extended lanes beat the
    // `#PLAYER 3` + channel `17` POPN-9 rule".
    const dp = await parseChartFile(resolve(rootDir, 'test/fixtures/48key-keyboard-dp.bme'));
    expect(dp.metadata.title).toBe('48 KEY Keyboard Test (DP)');
    expect(dp.bms.player).toBe(3);
    for (const lane of lanes) {
      expect(dp.events.some((event) => event.channel === `1${lane}`)).toBe(true);
      expect(dp.events.some((event) => event.channel === `2${lane}`)).toBe(true);
    }
    expect(dp.events.some((event) => event.channel.startsWith('E'))).toBe(true);
  });

  test('BMS: auto-detects and reads Shift_JIS files', async () => {
    const chartPath = resolve(rootDir, 'test/fixtures/sjis-encoding-test.bms');
    const json = await parseChartFile(chartPath);

    expect(json.metadata.title).toBe('テスト曲');
    expect(json.metadata.artist).toBe('佐藤');

    // `sjis-encoding-test.json` is the checked-in IR for that chart, so the decoded text is pinned as data rather
    // than only as two assertions — an encoding regression shows up as a whole-document diff.
    const expected = JSON.parse(await readFile(resolve(rootDir, 'test/fixtures/sjis-encoding-test.json'), 'utf8'));
    expect(json).toEqual(expected);
  });

  test('BMS: uses 130 BPM when #BPM is omitted', () => {
    const parsed = parseChart(['#TITLE No BPM', '#00111:01', ''].join('\n'));
    expect(parsed.sourceFormat).toBe('bms');
    expect(parsed.metadata.bpm).toBe(130);
  });

  test('BMS: keeps declared #BPM even when it is 120', () => {
    const parsed = parseChart(['#TITLE Explicit BPM', '#BPM 120', '#00111:01', ''].join('\n'));
    expect(parsed.sourceFormat).toBe('bms');
    expect(parsed.metadata.bpm).toBe(120);
  });

  test('BMS: accepts #END IF / #END / #ELSE IF control-flow spelling variants', () => {
    // These misspellings exist in released charts. Without the aliases the #IF block never closes, so a
    // non-matching #RANDOM roll silently dropped every line down to EOF.
    const source = [
      '#BPM 120',
      '#RANDOM 2',
      '#IF 1',
      '#00111:01',
      '#ELSE IF 2',
      '#00111:02',
      '#END IF',
      '#00211:03',
      '',
    ].join('\n');
    const parsed = parseChart(source);

    const branch1 = resolveBMSControlFlow(parsed, { random: () => 0 });
    expect(branch1.events.map((event) => `${event.measure}:${event.value}`)).toEqual(['1:01', '2:03']);
    expect(branch1.metadata.extras.END).toBeUndefined();

    const branch2 = resolveBMSControlFlow(parsed, { random: () => 0.9999999 });
    expect(branch2.events.map((event) => `${event.measure}:${event.value}`)).toEqual(['1:02', '2:03']);

    // Bare `#END` also closes the block; the measure-2 note must survive a non-matching roll.
    const bareEndSource = ['#BPM 120', '#RANDOM 2', '#IF 1', '#00111:01', '#END', '#00211:03', ''].join('\n');
    const bareEnd = resolveBMSControlFlow(parseChart(bareEndSource), { random: () => 0.9999999 });
    expect(bareEnd.events.map((event) => `${event.measure}:${event.value}`)).toEqual(['2:03']);

    // `#END <other value>` is NOT a control-flow alias — it stays an unknown header.
    const endOther = parseChart('#BPM 120\n#END CREDITS\n#00111:01\n');
    expect(endOther.metadata.extras.END).toBe('CREDITS');
  });

  test.each([
    // An unusable pair is a rest, and the objects around it stay in place.
    ['01--02', ['0/3=01', '2/3=02']],
    // LR2 reads an unusable character as 0 and keeps the other one of its slot. beatoraja drops the whole slot.
    ['0!02', ['1/2=02']],
    ['!102', ['0/2=01', '1/2=02']],
    // Whitespace takes slots too, and text after the data is read as objects.
    ['0102  03', ['0/4=01', '1/4=02', '3/4=03']],
    ['0102 0304', ['0/4=01', '1/4=02', '3/4=30']],
    [' 0102', ['1/2=10']],
    // A trailing odd character is dropped.
    ['01020', ['0/2=01', '1/2=02']],
  ])('BMS: every two characters of the object data %j are one slot', (data, expected) => {
    const slots = (events: ReturnType<typeof parseChart>['events']) =>
      events.map(({ position, value }) => `${position.join('/')}=${value}`);
    expect(slots(parseChart(`#BPM 120\n#00111:${data}\n`).events)).toEqual(expected);

    const branched = parseChart(`#BPM 120\n#RANDOM 1\n#IF 1\n#00111:${data}\n#ENDIF\n#ENDRANDOM\n`);
    expect(slots(resolveBMSControlFlow(branched, { random: () => 0 }).events)).toEqual(expected);
  });

  test.each([
    ['#WAV01:a.wav', { resources: { wav: { '01': 'a.wav' } } }],
    // The value starts at a fixed column, so the first letter of the name is taken as the separator.
    ['#WAV2Nsyn_pon.wav', { resources: { wav: { '2N': 'yn_pon.wav' } } }],
    ['#BMPZY:_BGA.wmv', { resources: { bmp: { ZY: '_BGA.wmv' } } }],
    ['#BPM01:150.5', { resources: { bpm: { '01': 150.5 } } }],
    ['#STOP01=48', { resources: { stop: { '01': 48 } } }],
    ['#SCROLL01:0.5', { bms: { scroll: { '01': 0.5 } } }],
    ['#SPEED01:2', { bms: { speed: { '01': 2 } } }],
    ['#TITLE:abc', { metadata: { title: 'abc' } }],
    ['#SUBTITLE<SP ANOTHER>', { metadata: { subtitle: 'SP ANOTHER>' } }],
    ['#playlevel:5', { metadata: { playLevel: 5 } }],
    ['#GENLE Trance', { metadata: { genre: 'Trance', extras: {} } }],
    ['#WAVCMD 00 01 50', { bms: { wavCmds: ['00 01 50'] } }],
  ])('BMS: reads the header %s', (line, expected) => {
    expect(parseChart(`#BPM 120\n${line}\n`, 'chart.bms')).toMatchObject(expected);
  });

  test('BMS: a header that LR2 reads only with a space, or a longer name, is not read without one', () => {
    const parsed = parseChart('#BPM 120\n#RANK:3\n#TOTAL:300\n#LNOBJ:ZZ\n#TITLES:abc\n#TITLE2 abc\n', 'chart.bms');
    expect(parsed.metadata).toMatchObject({ extras: { TITLE2: 'abc' } });
    expect(parsed.metadata.rank).toBeUndefined();
    expect(parsed.metadata.total).toBeUndefined();
    expect(parsed.metadata.title).toBeUndefined();
    expect(parsed.bms.lnObjs ?? []).toEqual([]);
  });

  test.each(['#ENDIF;', '#ENDIF//end', '#ENDIF2', '#endif:'])('BMS: %s closes the #IF block', (endIf) => {
    const parsed = parseChart(`#BPM 120\n#RANDOM 2\n#IF 1\n#00111:01\n${endIf}\n#00211:02\n`);
    const values = (roll: number) =>
      resolveBMSControlFlow(parsed, { random: () => roll }).events.map((event) => event.value);
    expect(values(0)).toEqual(['01', '02']);
    expect(values(0.99)).toEqual(['02']);
  });

  test('BMS: #RANDOM and #IF take any character before their number', () => {
    const parsed = parseChart('#BPM 120\n#RANDOM:2\n#IF:2\n#00111:01\n#ENDIF\n#ENDRANDOM;\n');
    expect(resolveBMSControlFlow(parsed, { random: () => 0 }).events).toEqual([]);
    expect(resolveBMSControlFlow(parsed, { random: () => 0.99 }).events).toHaveLength(1);
  });

  test('BMS: of #GENRE and #GENLE the later line counts', () => {
    expect(parseChart('#GENRE A\n#GENLE B\n', 'chart.bms').metadata.genre).toBe('B');
    expect(parseChart('#GENLE B\n#GENRE A\n', 'chart.bms').metadata.genre).toBe('A');
  });

  test('Be-Music JSON: a #GENLE kept in metadata.extras becomes the genre unless there is one', () => {
    const legacy = parseChart('#BPM 120\n', 'chart.bms');
    legacy.metadata.extras = { GENLE: 'Trance' };
    const reparsed = parseChart(JSON.stringify(legacy), 'chart.json');
    expect(reparsed.metadata).toMatchObject({ genre: 'Trance', extras: {} });
    legacy.metadata.genre = 'House';
    expect(parseChart(JSON.stringify(legacy), 'chart.json').metadata.genre).toBe('House');
  });

  test('BMS: accepts CR-only line endings', () => {
    const parsed = parseChart('#TITLE CR Only\r#BPM 150\r#00111:01\r');

    expect(parsed.sourceFormat).toBe('bms');
    expect(parsed.metadata.title).toBe('CR Only');
    expect(parsed.metadata.bpm).toBe(150);
    expect(parsed.events).toContainEqual({
      measure: 1,
      channel: '11',
      position: [0, 1],
      value: '01',
    });
  });

  test('BMS: parses #RANK 4 as metadata rank 4', () => {
    const parsed = parseChart(['#TITLE Rank 4', '#RANK 4', '#00111:01', ''].join('\n'));

    expect(parsed.sourceFormat).toBe('bms');
    expect(parsed.metadata.rank).toBe(4);
  });

  test('BMS: parses #STAGEFILE into metadata.stageFile', () => {
    const parsed = parseChart(['#TITLE StageFile', '#STAGEFILE loading.png', '#00111:01', ''].join('\n'));

    expect(parsed.sourceFormat).toBe('bms');
    expect(parsed.metadata.stageFile).toBe('loading.png');
  });

  test('BMS: parses #PLAYLEVEL 0 as metadata playLevel 0', () => {
    const parsed = parseChart(['#TITLE PlayLevelZero', '#PLAYLEVEL 0', '#00111:01', ''].join('\n'));

    expect(parsed.sourceFormat).toBe('bms');
    expect(parsed.metadata.playLevel).toBe(0);
  });

  test('BMS: parses string #PLAYLEVEL values without discarding them', () => {
    const parsed = parseChart(['#TITLE PlayLevelString', '#PLAYLEVEL 安心', '#00111:01', ''].join('\n'));

    expect(parsed.sourceFormat).toBe('bms');
    expect(parsed.metadata.playLevel).toBe('安心');
  });

  test('BMS: keeps the last #DEFEXRANK with decimals', () => {
    const parsed = parseChart(['#TITLE DefExRank', '#DEFEXRANK 120', '#DEFEXRANK 199.97', '#00111:01', ''].join('\n'));

    expect(parsed.sourceFormat).toBe('bms');
    expect(parsed.bms.defExRank).toBe(199.97);
  });

  test('BMS: keeps 130 fallback unless a control-flow branch applies #BPM', () => {
    const parsed = parseChart(['#RANDOM 2', '#IF 1', '#BPM 150', '#ENDIF', '#ENDRANDOM', '#00111:01', ''].join('\n'));
    expect(parsed.metadata.bpm).toBe(130);

    const resolvedWhenBranchIsActive = resolveBMSControlFlow(parsed, { random: () => 0 });
    expect(resolvedWhenBranchIsActive.metadata.bpm).toBe(150);

    const resolvedWhenBranchIsInactive = resolveBMSControlFlow(parsed, { random: () => 0.9999999 });
    expect(resolvedWhenBranchIsInactive.metadata.bpm).toBe(130);
  });

  test('BMS: a negative STOP after a RANDOM block preserves the selected slot', () => {
    const chart = parseChart('#RANDOM 2\n#IF 1\n#STOP01 48.9\n#ENDIF\n#ENDRANDOM\n#STOP01 -12');
    expect(resolveBMSControlFlow(chart, { random: () => 0 }).resources.stop['01']).toBe(48);
    expect(resolveBMSControlFlow(chart, { random: () => 0.99 }).resources.stop['01']).toBeLessThanOrEqual(0);
  });

  test('BMS: applies headers in file order across a taken branch, as LR2 and beatoraja do', () => {
    const source = [
      '#WAV01 top-before.wav',
      '#BPM 120',
      '#RANDOM 1',
      '#IF 1',
      '#WAV01 branch.wav',
      '#WAV02 branch.wav',
      '#BPM 150',
      '#STP 001.000 100',
      '#ENDIF',
      '#ENDRANDOM',
      '#WAV02 top-after.wav',
      '#BPM 180',
      '#STP 002.000 100',
      '#00111:0102',
      '',
    ].join('\n');
    const resolved = resolveBMSControlFlow(parseChart(source), { random: () => 0 });

    // A branch line beats an earlier top-level line and loses to a later one, whatever the header.
    expect(resolved.resources.wav['01']).toBe('branch.wav');
    expect(resolved.resources.wav['02']).toBe('top-after.wav');
    expect(resolved.metadata.bpm).toBe(180);
    // Repeatable commands still add up.
    expect([...resolved.bms.stp].sort()).toEqual(['001.000 100', '002.000 100']);

    // The rule survives a round trip through the JSON IR.
    const viaJSON = resolveBMSControlFlow(parseChart(JSON.stringify(parseChart(source)), 'chart.json'), {
      random: () => 0,
    });
    expect(viaJSON.resources.wav['02']).toBe('top-after.wav');
    expect(viaJSON.metadata.bpm).toBe(180);
  });

  test('BMS: parses extension headers into dedicated fields', async () => {
    const json = await parseChartFile(unifiedBMSChartPath);

    expect(json.bms.preview).toBe('sample.wav');
    expect(json.bms.player).toBe(3);
    expect(json.bms.pathWAV).toBe('./');
    expect(json.bms.baseBPM).toBe(128);
    expect(json.bms.stp).toEqual(['008.192']);
    expect(json.bms.option).toBe('RANDOM');
    expect(json.bms.changeOption['01']).toBe('MIRROR');
    expect(json.bms.changeOption['02']).toBe('RANDOM');
    expect(json.bms.wavCmd).toBe('legacy');
    expect(json.bms.lnType).toBe(1);
    expect(json.bms.lnMode).toBe(1);
    expect(json.bms.lnObjs).toEqual(['AA', 'AB']);
    expect(json.bms.volWAV).toBe(90);
    expect(json.bms.defExRank).toBe(120);
    expect(json.bms.exRank['01']).toBe('120,90,60,30');
    expect(json.bms.argb['01']).toBe('FF000000');
    expect(json.bms.exWAV['01']).toBe('ex_sample.wav');
    expect(json.bms.exBMP['01']).toBe('ex_image.bmp');
    expect(json.bms.bga['01']).toBe('01');
    expect(json.bms.scroll['01']).toBe(0.5);
    expect(json.bms.scroll['02']).toBe(1);
    expect(json.bms.scroll['03']).toBe(1.5);
    expect(json.bms.poorBGA).toBe('03');
    expect(json.bms.swBGA['01']).toBe('02');
    expect(json.bms.videoFile).toBe('demo.mp4');
    expect(json.bms.midiFile).toBe('demo.mid');
    expect(json.bms.materials).toBe('demo.materials');
    expect(json.bms.divideProp).toBe('lane=2');
    expect(json.bms.charset).toBe('UTF-8');
    expect(json.events.some((event) => event.channel === 'SC' && event.value === '01')).toBe(true);

    expect(json.metadata.extras.PREVIEW).toBeUndefined();
    expect(json.metadata.extras.PLAYER).toBeUndefined();
    expect(json.metadata.extras.PATH_WAV).toBeUndefined();
    expect(json.metadata.extras.BASEBPM).toBeUndefined();
    expect(json.metadata.extras.STP).toBeUndefined();
    expect(json.metadata.extras.OPTION).toBeUndefined();
    expect(json.metadata.extras.CHANGEOPTION01).toBeUndefined();
    expect(json.metadata.extras.CHANGEOPTION02).toBeUndefined();
    expect(json.metadata.extras.WAVCMD).toBeUndefined();
    expect(json.metadata.extras.LNTYPE).toBeUndefined();
    expect(json.metadata.extras.LNMODE).toBeUndefined();
    expect(json.metadata.extras.LNOBJ).toBeUndefined();
    expect(json.metadata.extras.VOLWAV).toBeUndefined();
    expect(json.metadata.extras.DEFEXRANK).toBeUndefined();
    expect(json.metadata.extras.EXRANK01).toBeUndefined();
    expect(json.metadata.extras.ARGB01).toBeUndefined();
    expect(json.metadata.extras.EXWAV01).toBeUndefined();
    expect(json.metadata.extras.EXBMP01).toBeUndefined();
    expect(json.metadata.extras.BGA01).toBeUndefined();
    expect(json.metadata.extras.SCROLL01).toBeUndefined();
    expect(json.metadata.extras.SCROLL02).toBeUndefined();
    expect(json.metadata.extras.SCROLL03).toBeUndefined();
    expect(json.metadata.extras.POORBGA).toBeUndefined();
    expect(json.metadata.extras.SWBGA01).toBeUndefined();
    expect(json.metadata.extras.VIDEOFILE).toBeUndefined();
    expect(json.metadata.extras.MIDIFILE).toBeUndefined();
    expect(json.metadata.extras.MATERIALS).toBeUndefined();
    expect(json.metadata.extras.DIVIDEPROP).toBeUndefined();
    expect(json.metadata.extras.CHARSET).toBeUndefined();
  });

  test('BMS: parses SPEED indexed headers and SP keyframes into bms extensions/events', async () => {
    // `scroll-speed-gimmick.bms` is the fixture for the whole timing / drawing gimmick family; measure 7 is its
    // dedicated `SP` (note-spacing) bar.
    const parsed = await parseChartFile(resolve(rootDir, 'test/fixtures/scroll-speed-gimmick.bms'));

    expect(parsed.bms.speed['01']).toBe(1);
    expect(parsed.bms.speed['02']).toBe(0.5);
    expect(parsed.bms.speed['03']).toBe(2);
    expect(parsed.events.filter((event) => event.measure === 7 && event.channel === 'SP')).toEqual([
      { measure: 7, channel: 'SP', position: [0, 3], value: '01' },
      { measure: 7, channel: 'SP', position: [1, 3], value: '02' },
      { measure: 7, channel: 'SP', position: [2, 3], value: '03' },
    ]);
  });

  test('BMS: keeps all LNOBJ declarations in declaration order', () => {
    const parsed = parseChart(['#LNOBJ AA', '#LNOBJ BB', '#00111:01', ''].join('\n'));

    expect(parsed.bms.lnObjs).toEqual(['AA', 'BB']);
    expect(parsed.metadata.extras.LNOBJ).toBeUndefined();
  });

  test('BMS: prefers EOF-side definitions for duplicate headers, indexed headers, and measure lengths', () => {
    const parsed = parseChart(
      [
        '#TITLE First Title',
        '#TITLE Final Title',
        '#BPM 120',
        '#BPM 150',
        '#WAV01 first.wav',
        '#WAV01 second.wav',
        '#SCROLL01 0.5',
        '#SCROLL01 -1',
        '#00102:1.5',
        '#00102:0.75',
        '#00111:01',
        '',
      ].join('\n'),
    );

    expect(parsed.metadata.title).toBe('Final Title');
    expect(parsed.metadata.bpm).toBe(150);
    expect(parsed.resources.wav['01']).toBe('second.wav');
    expect(parsed.bms.scroll['01']).toBe(-1);
    expect(parsed.measures).toContainEqual({ index: 1, length: 0.75 });
  });

  test('BMS: preserves repeated STP, LNOBJ, and control-flow entries instead of collapsing them', () => {
    const parsed = parseChart(
      [
        '#STP 001.192',
        '#STP 002.096',
        '#LNOBJ AA',
        '#LNOBJ BB',
        '#RANDOM 2',
        '#IF 1',
        '#TITLE Branch Title',
        '#ENDIF',
        '#ENDRANDOM',
        '#00111:01',
        '',
      ].join('\n'),
    );

    expect(parsed.bms.stp).toEqual(['001.192', '002.096']);
    expect(parsed.bms.lnObjs).toEqual(['AA', 'BB']);
    expect(parsed.metadata.title).toBeUndefined();
    expect(parsed.bms.controlFlow).toEqual([
      { kind: 'directive', command: 'RANDOM', value: '2' },
      { kind: 'directive', command: 'IF', value: '1' },
      { kind: 'header', command: 'TITLE', value: 'Branch Title' },
      { kind: 'directive', command: 'ENDIF', value: undefined },
      { kind: 'directive', command: 'ENDRANDOM', value: undefined },
    ]);
  });

  test('BMS: stamps duplicate normal-note lines across branches without changing other events', () => {
    const parsed = parseChart(
      ['#00111:0102', '#00211:03', '#RANDOM 1', '#IF 1', '#00111:04', '#ENDIF', '#ENDRANDOM', '#00111:05'].join('\n'),
    );

    expect(new Map(parsed.events.map((event) => [event.value, event.bmsLineOrder]))).toEqual(
      new Map([
        ['01', 0],
        ['02', 0],
        ['03', undefined],
        ['05', 7],
      ]),
    );
    expect(parsed.bms.controlFlow.find((entry) => entry.kind === 'object')?.events[0]?.bmsLineOrder).toBe(4);
  });

  test.each([
    [['#001D1:0B', '#001D1:0A'], 11],
    [['#001D1:0A', '#001D1:0B'], 10],
    [['#RANDOM 1', '#IF 1', '#001D1:0A', '#ENDIF', '#ENDRANDOM', '#001D1:0B'], 10],
    [['#001D1:0B', '#RANDOM 1', '#IF 1', '#001D1:0A', '#ENDIF', '#ENDRANDOM'], 11],
  ])('BMS: of two mines at one position the one of the first line counts (%s)', (lines, damage) => {
    const resolved = resolveBMSControlFlow(parseChart(lines.join('\n')), { random: () => 0 });
    expect(resolveChart(resolved).mines.map((mine) => mine.damage)).toEqual([damage]);
  });

  test('BMS: counts complete slots in captured and preserved object streams', () => {
    const parsed = parseChart(
      ['#BASE 62', '#00111:0a!000BZ', '#RANDOM 1', '#IF 1', '#00211:000aZ', '#ENDIF', '#ENDRANDOM'].join('\n'),
    );
    const eventSlots = (events: typeof parsed.events) => events.map(({ position, value }) => [position, value]);
    expect(eventSlots(parsed.events)).toEqual([
      [[0, 4], '0a'],
      [[3, 4], 'BZ'],
    ]);
    expect(eventSlots(parsed.preservation.bms.objectLines[0]!.events)).toEqual(eventSlots(parsed.events));
    const captured = parsed.bms.controlFlow.find((entry) => entry.kind === 'object');
    expect(eventSlots(captured!.events)).toEqual([[[1, 2], '0a']]);
  });

  test('BMS: preserves non-control-flow object line boundaries for roundtrip', () => {
    const parsed = parseChart(
      [
        '#TITLE First',
        '#00113:11111111',
        '#00113:0022332255224400',
        '#00113:0066',
        '#00101:11',
        '#00101:22',
        '#001A6:11',
        '#001A6:22',
        '#00102:1.5',
        '#00102:0.75',
        '',
      ].join('\n'),
    );

    expect(parsed.preservation.bms.sourceLines.map((line) => line.kind)).toEqual([
      'header',
      'object',
      'object',
      'object',
      'object',
      'object',
      'object',
      'object',
      'object',
      'object',
    ]);
    expect(
      parsed.preservation.bms.objectLines.map(
        (line) => `${line.measure}:${line.channel}:${line.events.length}:${line.measureLength ?? '-'}`,
      ),
    ).toEqual([
      '1:13:4:-',
      '1:13:6:-',
      '1:13:1:-',
      '1:01:1:-',
      '1:01:1:-',
      '1:A6:1:-',
      '1:A6:1:-',
      '1:02:0:1.5',
      '1:02:0:0.75',
    ]);
  });

  test('BMS: parses RANDOM/IF/SWITCH control flow directives', async () => {
    const parsed = await parseChartFile(unifiedBMSChartPath);

    expect(parsed.resources.wav['02']).toBe('branch.wav');
    expect(parsed.bms.controlFlow.length).toBeGreaterThan(0);
    expect(parsed.events.some((event) => event.measure === 20 && event.channel === '12')).toBe(false);
    expect(parsed.events.some((event) => event.measure === 21 && event.channel === '16')).toBe(false);
    expect(parsed.events.some((event) => event.measure === 23 && event.channel === '22')).toBe(false);

    const resolvedWhenRandomIs1 = resolveBMSControlFlow(parsed, { random: () => 0 });
    expect(resolvedWhenRandomIs1.resources.wav['02']).toBe('right.wav');
    expect(resolvedWhenRandomIs1.events.some((event) => event.measure === 20 && event.channel === '12')).toBe(true);
    expect(resolvedWhenRandomIs1.events.some((event) => event.measure === 22 && event.channel === '11')).toBe(false);
    expect(resolvedWhenRandomIs1.events.some((event) => event.measure === 22 && event.channel === '12')).toBe(true);
    expect(resolvedWhenRandomIs1.events.some((event) => event.measure === 22 && event.channel === '13')).toBe(false);
    expect(resolvedWhenRandomIs1.events.some((event) => event.measure === 21 && event.channel === '16')).toBe(true);
    expect(resolvedWhenRandomIs1.events.some((event) => event.measure === 22 && event.channel === '14')).toBe(false);
    expect(resolvedWhenRandomIs1.events.some((event) => event.measure === 22 && event.channel === '15')).toBe(false);
    expect(resolvedWhenRandomIs1.events.some((event) => event.measure === 22 && event.channel === '18')).toBe(false);
    expect(resolvedWhenRandomIs1.events.some((event) => event.measure === 23 && event.channel === '21')).toBe(false);
    expect(resolvedWhenRandomIs1.events.some((event) => event.measure === 23 && event.channel === '22')).toBe(true);
    expect(resolvedWhenRandomIs1.events.some((event) => event.measure === 23 && event.channel === '23')).toBe(true);
    expect(resolvedWhenRandomIs1.events.some((event) => event.measure === 23 && event.channel === '24')).toBe(false);

    const resolvedWhenRandomIs2 = resolveBMSControlFlow(parsed, { random: () => 0.9999999 });
    expect(resolvedWhenRandomIs2.events.some((event) => event.measure === 23 && event.channel === '23')).toBe(false);
    expect(resolvedWhenRandomIs2.events.some((event) => event.measure === 23 && event.channel === '24')).toBe(true);

    expect(parsed.metadata.extras.RANDOM).toBeUndefined();
    expect(parsed.metadata.extras.SWITCH).toBeUndefined();
    expect(parsed.metadata.extras.SETRANDOM).toBeUndefined();
    expect(parsed.metadata.extras.SETSWITCH).toBeUndefined();
  });

  test('BMS: resolves control flow with explicit draws, the same draws always giving the same chart', async () => {
    const parsed = await parseChartFile(unifiedBMSChartPath);
    for (const roll of [0, 0.5, 0.9999999]) {
      const draws = drawRandomOutcomes(parsed, () => roll);
      const resolved = resolveBMSControlFlowWithDraws(parsed, draws);
      expect(resolveBMSControlFlowWithDraws(parsed, draws)).toEqual(resolved);
      // `resolveBMSControlFlow` is the same resolution with draws it makes itself.
      expect(resolveBMSControlFlow(parsed, { random: () => roll })).toEqual(resolved);
    }
    // Resolving does not touch the source chart.
    expect(parsed.events.some((event) => event.measure === 20 && event.channel === '12')).toBe(false);
  });

  test('BMS: a resolved chart carries no control flow, so resolving it again changes nothing', () => {
    const parsed = parseChart(
      [
        '#RANDOM 2',
        '#IF 1',
        '#WAV01 one.wav',
        '#00111:01',
        '#ENDIF',
        '#IF 2',
        '#00112:01',
        '#ENDIF',
        '#ENDRANDOM',
      ].join('\n'),
      'bms',
    );
    const resolved = resolveBMSControlFlow(parsed, { random: () => 0 });
    expect(resolved.bms.controlFlow).toEqual([]);
    expect(resolved.events.map((event) => event.channel)).toEqual(['11']);
    for (const roll of [0, 0.9]) {
      // Without control flow there is nothing left to draw, so no roll can stack a second branch on top.
      expect(resolveBMSControlFlow(resolved, { random: () => roll })).toEqual(resolved);
    }
    expect(parsed.bms.controlFlow.length).toBeGreaterThan(0);
  });

  test('BMS: rejects draws that were not drawn for the chart', () => {
    const parsed = parseChart(['#RANDOM 2', '#IF 1', '#00111:01', '#ENDIF', '#ENDRANDOM'].join('\n'), 'bms');
    expect(() => resolveBMSControlFlowWithDraws(parsed, [])).toThrow(RangeError);
    expect(() => resolveBMSControlFlowWithDraws(parsed, [{ command: 'RANDOM', range: 2, value: 3 }])).toThrow(
      RangeError,
    );
    const plain = parseChart('#00111:01', 'bms');
    expect(() => resolveBMSControlFlowWithDraws(plain, [{ command: 'RANDOM', range: 2, value: 1 }])).toThrow(
      RangeError,
    );
    expect(resolveBMSControlFlowWithDraws(plain, [])).toEqual(plain);
  });

  test('bmson: maps version/lines/info.resolution into IR', async () => {
    const chartPath = resolve(rootDir, 'test/fixtures/bmson-lines-resolution-test.bmson');
    const input = await readFile(chartPath, 'utf8');
    const json = parseBmson(input);

    expect(json.sourceFormat).toBe('bmson');
    expect(json.bmson.version).toBe('1.0.0');
    expect(json.bmson.info.resolution).toBe(240);
    expect(json.preservation.bmson.lines).toEqual([0, 960, 1680, 2640]);
    expect(json.preservation.bmson.soundChannels.map((channel) => channel.name)).toEqual(['sample.wav']);
    expect(json.preservation.bmson.bpmEvents.map((event) => event.bpm)).toEqual([180]);
    expect(json.preservation.bmson.stopEvents.map((event) => event.duration)).toEqual([96]);
    expect(json.measures).toEqual([{ index: 1, length: 0.75 }]);

    expect(
      json.events.some(
        (event) =>
          event.channel === '11' && event.measure === 1 && event.position[0] === 240 && event.position[1] === 720,
      ),
    ).toBe(true);
    expect(
      json.events.some(
        (event) =>
          event.channel === '08' && event.measure === 1 && event.position[0] === 0 && event.position[1] === 720,
      ),
    ).toBe(true);
  });

  test.each([
    ['info.resolution', { info: { init_bpm: 120, resolution: -480 } }],
    ['root resolution', { info: { init_bpm: 120 }, resolution: -480 }],
  ])('bmson: a negative %s is read as its absolute value per the 1.0.0 spec', (_label, document) => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        ...document,
        sound_channels: [{ name: 'sample.wav', notes: [{ x: 1, y: 960 }] }],
      }),
    );

    // Spec: "If negative, take the absolute value." At 480 pulses per quarter note, y = 960 is beat 2 of measure 0.
    expect(json.bmson.info.resolution).toBe(480);
    expect(json.events).toEqual([{ measure: 0, channel: '11', position: [960, 1920], value: '01' }]);
  });

  test('bmson: preserves bga/info extensions and notes.l/c in IR', async () => {
    const chartPath = resolve(rootDir, 'test/fixtures/bmson-strict-features.bmson');
    const input = await readFile(chartPath, 'utf8');
    const json = parseBmson(input);

    expect(json.bmson.info.subartists).toEqual(['Alice', 'Bob']);
    expect(json.bmson.info.chartName).toBe('HYPER');
    expect(json.bmson.info.modeHint).toBe('beat-7k');
    expect(json.bmson.info.judgeRank).toBe(125);
    expect(json.bmson.info.total).toBe(340);
    expect(json.bmson.info.backImage).toBe('back.png');
    expect(json.bmson.info.eyecatchImage).toBe('eye.png');
    expect(json.bmson.info.bannerImage).toBe('banner.png');
    expect(json.bmson.info.previewMusic).toBe('preview.ogg');
    expect(json.metadata.rank).toBe(125);
    expect(json.metadata.total).toBe(340);

    expect(json.bmson.bga.header).toEqual([
      { id: 1, name: 'base.png' },
      { id: 2, name: 'layer.png' },
      { id: 3, name: 'poor.png' },
    ]);
    expect(json.bmson.bga.events).toEqual([{ y: 0, id: 1 }]);
    expect(json.bmson.bga.layerEvents).toEqual([{ y: 480, id: 2 }]);
    expect(json.bmson.bga.poorEvents).toEqual([{ y: 960, id: 3 }]);

    const longNote = json.events.find((event) => event.value === '01' && event.position[0] === 0);
    expect(longNote?.bmson?.l).toBe(120);
    expect(longNote?.bmson?.c).toBe(true);
    const normalNote = json.events.find((event) => event.value === '01' && event.position[0] > 0);
    expect(normalNote?.bmson?.l).toBe(0);
    expect(normalNote?.bmson?.c).toBe(false);
  });

  test('bmson: treats x=0/null notes as BGM(01) and prioritizes playable notes on same tick', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: {
          init_bpm: 120,
          resolution: 240,
        },
        sound_channels: [
          {
            name: 'sample.wav',
            notes: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { y: 240 }, { x: 1, y: 480 }],
          },
        ],
      }),
    );

    const bgmNotes = json.events.filter((event) => event.channel === '01');
    const playableNotes = json.events.filter((event) => event.channel === '11');

    expect(bgmNotes).toHaveLength(1);
    expect(playableNotes).toHaveLength(2);
    expect(bgmNotes[0].position).toEqual([240, 960]);
    expect(playableNotes.some((event) => event.position[0] === 0)).toBe(true);
    expect(playableNotes.some((event) => event.position[0] === 480)).toBe(true);
  });

  test('bmson: mode_hint=beat-7k routes x=6/7 onto channels 18/19 and x=8 onto scratch (16)', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' },
        sound_channels: [
          {
            name: 'sample.wav',
            // Each note one beat apart so measures are stable for assertion. Resolution 240, four beats / measure → one
            // x value per beat fits inside measure 0 / 1.
            notes: [
              { x: 1, y: 0 },
              { x: 2, y: 240 },
              { x: 3, y: 480 },
              { x: 4, y: 720 },
              { x: 5, y: 960 },
              { x: 6, y: 1200 },
              { x: 7, y: 1440 },
              { x: 8, y: 1680 },
            ],
          },
        ],
      }),
    );

    const sortedChannels = json.events
      .slice()
      .sort(
        (left, right) =>
          left.measure - right.measure || left.position[0] / left.position[1] - right.position[0] / right.position[1],
      )
      .map((event) => event.channel);
    expect(sortedChannels).toEqual(['11', '12', '13', '14', '15', '18', '19', '16']);
  });

  test.each([
    ['beat-5k', [1, 2, 3, 4, 5, 8], ['11', '12', '13', '14', '15', '16']],
    [
      'beat-10k',
      [1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 16],
      ['11', '12', '13', '14', '15', '16', '21', '22', '23', '24', '25', '26'],
    ],
  ])(
    'bmson: mode_hint=%s puts the scratch on x 8 (and 16) like the bmson spec and beatoraja',
    (modeHint, xs, channels) => {
      // bmson spec "Canonical List of Mode Hints" (`doc/index.rst` L825 / L827) and jbms-parser BMSONDecoder's
      // `keyassign`: each side spans 8 `x` values with the scratch last, so x 6 / 7 (14 / 15) have no lane.
      const json = parseBmson(
        JSON.stringify({
          version: '1.0.0',
          info: { init_bpm: 120, resolution: 240, mode_hint: modeHint },
          sound_channels: [{ name: 'sample.wav', notes: xs.map((x, index) => ({ x, y: index * 240 })) }],
        }),
      );

      const sortedChannels = json.events
        .slice()
        .sort(
          (left, right) =>
            left.measure - right.measure || left.position[0] / left.position[1] - right.position[0] / right.position[1],
        )
        .map((event) => event.channel);
      expect(sortedChannels).toEqual(channels);
    },
  );

  test('bmson: mode_hint=popn-9k routes x=6..9 onto the PMS-STD 22..25 channels', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'popn-9k' },
        sound_channels: [
          {
            name: 'sample.wav',
            notes: [
              { x: 5, y: 0 },
              { x: 6, y: 240 },
              { x: 7, y: 480 },
              { x: 8, y: 720 },
              { x: 9, y: 960 },
            ],
          },
        ],
      }),
    );

    const channels = json.events
      .slice()
      .sort(
        (left, right) =>
          left.measure - right.measure || left.position[0] / left.position[1] - right.position[0] / right.position[1],
      )
      .map((event) => event.channel);
    expect(channels).toEqual(['15', '22', '23', '24', '25']);
  });

  test('bmson: mode_hint=keyboard-24k maps x=1..24 onto 11..1O and the wheel x=25 / 26 onto 1P / 1Q, without compacting', () => {
    const xs = [1, 9, 10, 24, 25, 26];
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'keyboard-24k' },
        sound_channels: [{ name: 'key.wav', notes: xs.map((x, index) => ({ x, y: index * 240 })) }],
        mine_channels: [
          {
            name: 'mine.wav',
            notes: [
              { x: 10, y: 0 },
              { x: 26, y: 240 },
            ],
          },
        ],
        key_channels: [{ name: 'hidden.wav', notes: [{ x: 24, y: 480 }] }],
      }),
    );

    expect(sortEventsByTime(json.events.filter((event) => event.channel.startsWith('1')))).toEqual([
      '11',
      '19',
      '1A',
      '1O',
      '1P',
      '1Q',
    ]);
    // Mines and hidden notes take the same lanes on the landmine and invisible banks.
    expect(sortEventsByTime(json.events.filter((event) => event.channel.startsWith('D')))).toEqual(['DA', 'DQ']);
    expect(sortEventsByTime(json.events.filter((event) => event.channel.startsWith('3')))).toEqual(['3O']);
  });

  test('bmson: mode_hint=keyboard-24k keeps a sparse chart on its own lanes (no positional compaction)', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'keyboard-24k' },
        sound_channels: [
          {
            name: 'key.wav',
            notes: [
              { x: 13, y: 0 },
              { x: 26, y: 240 },
            ],
          },
        ],
      }),
    );

    expect(sortEventsByTime(json.events)).toEqual(['1D', '1Q']);
  });

  test('bmson: mode_hint=keyboard-24k-double maps x=27..52 onto the 2P bank with the wheel on 2P / 2Q', () => {
    const xs = [1, 25, 26, 27, 35, 36, 50, 51, 52];
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'keyboard-24k-double' },
        sound_channels: [{ name: 'key.wav', notes: xs.map((x, index) => ({ x, y: index * 240 })) }],
        mine_channels: [{ name: 'mine.wav', notes: [{ x: 52, y: 0 }] }],
        key_channels: [{ name: 'hidden.wav', notes: [{ x: 36, y: 0 }] }],
      }),
    );

    expect(
      sortEventsByTime(json.events.filter((event) => event.channel.startsWith('1') || event.channel.startsWith('2'))),
    ).toEqual(['11', '1P', '1Q', '21', '29', '2A', '2O', '2P', '2Q']);
    expect(json.events.filter((event) => event.channel.startsWith('E')).map((event) => event.channel)).toEqual(['EQ']);
    expect(json.events.filter((event) => event.channel.startsWith('4')).map((event) => event.channel)).toEqual(['4A']);
  });

  test('bmson: an unknown mode_hint numbers the lanes hidden notes and mines use along with the playable ones', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-3k' },
        sound_channels: [
          {
            name: 'key.wav',
            notes: [
              { x: 1, y: 0 },
              { x: 4, y: 240 },
            ],
          },
        ],
        key_channels: [{ name: 'hidden.wav', notes: [{ x: 2, y: 480 }] }],
        mine_channels: [{ name: 'mine.wav', notes: [{ x: 3, y: 720 }] }],
      }),
    );

    expect(sortEventsByTime(json.events)).toEqual(['11', '14', '32', 'D3']);
  });

  test.each(['beat-9k', 'BEAT-7K', 'unsupported-7k'])(
    'bmson: an unknown mode_hint (%s) whose lanes fit beat-7k reads as beat-7k, as beatoraja, Qwilight and Bemuse do',
    (modeHint) => {
      const json = parseBmson(
        JSON.stringify({
          version: '1.0.0',
          info: { init_bpm: 120, resolution: 240, mode_hint: modeHint },
          sound_channels: [
            {
              name: 'key.wav',
              notes: [
                { x: 1, y: 0 },
                { x: 6, y: 240 },
                { x: 7, y: 480 },
                { x: 8, y: 720 },
              ],
            },
          ],
          mine_channels: [{ name: 'mine.wav', notes: [{ x: 7, y: 960 }] }],
        }),
      );

      // x 6 / 7 are the 6th / 7th keys (18 / 19) and x 8 the scratch (16), not the next lanes in numeric order.
      expect(sortEventsByTime(json.events)).toEqual(['11', '18', '19', '16', 'D9']);
    },
  );

  test('bmson: an unknown mode_hint with lanes past x 8 keeps every lane, numbered in order', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'keyboard-36k' },
        sound_channels: [
          {
            name: 'key.wav',
            notes: [
              { x: 1, y: 0 },
              { x: 8, y: 240 },
              { x: 12, y: 480 },
            ],
          },
        ],
      }),
    );

    // beatoraja would turn x 12 into BGM; Be-Music keeps the chart playable.
    expect(sortEventsByTime(json.events)).toEqual(['11', '12', '13']);
  });

  test('bmson: mode_hint=keyboard-48k (BmsONE single-player 48 keys) is not aliased to keyboard-24k-double', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'keyboard-48k' },
        sound_channels: [
          {
            name: 'key.wav',
            notes: [
              { x: 30, y: 0 },
              { x: 40, y: 240 },
            ],
          },
        ],
      }),
    );

    // Unknown hint → positional fallback, so x=30 / 40 stay on the 1P side instead of being read as the 2P bank.
    expect(sortEventsByTime(json.events)).toEqual(['11', '12']);
  });

  test('bmson: missing mode_hint defaults to beat-7k per the 1.0.0 spec', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240 },
        sound_channels: [
          {
            name: 'sample.wav',
            notes: [
              { x: 7, y: 0 },
              { x: 1, y: 240 },
              { x: 5, y: 480 },
            ],
          },
        ],
      }),
    );

    // bmson 1.0.0 spec — "Default value is 'beat-7k'". x=1/5/7 route to the canonical 7-key channels 11 / 15 / 19
    // instead of the positional 11 / 12 / 13 fallback.
    const sortedChannels = json.events
      .slice()
      .sort(
        (left, right) =>
          left.measure - right.measure || left.position[0] / left.position[1] - right.position[0] / right.position[1],
      )
      .map((event) => event.channel);
    expect(sortedChannels).toEqual(['19', '11', '15']);
  });

  test('bmson: an unknown mode_hint is still loaded, on the beat-7k lanes when its x values fit them', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'kabuki-3k' },
        sound_channels: [
          {
            name: 'sample.wav',
            notes: [
              { x: 7, y: 0 },
              { x: 1, y: 240 },
              { x: 5, y: 480 },
            ],
          },
        ],
      }),
    );

    // Unknown mode_hints (`kabuki-3k` etc.) are read as beat-7k when every x fits its table, as other players read them.
    const sortedChannels = json.events
      .slice()
      .sort(
        (left, right) =>
          left.measure - right.measure || left.position[0] / left.position[1] - right.position[0] / right.position[1],
      )
      .map((event) => event.channel);
    expect(sortedChannels).toEqual(['19', '11', '15']);
  });

  test.each([
    ['beat-7k', 9],
    ['beat-5k', 6],
    ['beat-5k', 7],
    ['beat-10k', 14],
    ['beat-10k', 17],
    ['popn-5k', 6],
    ['keyboard-24k', 27],
  ])('bmson: an x outside the %s lane table is a BGM note, as in beatoraja', (modeHint, outsideX) => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: modeHint },
        sound_channels: [
          { name: 'key.wav', notes: [{ x: 1, y: 0 }] },
          { name: 'outside.wav', notes: [{ x: outsideX, y: 240 }] },
        ],
      }),
    );

    // beatoraja's BMSONDecoder maps `x` through the hint's key table and plays anything outside it as a background
    // note, so the sound still plays but no lane receives a note.
    expect(json.events.map((event) => [event.channel, event.value])).toEqual([
      ['11', '01'],
      ['01', '02'],
    ]);
  });

  test('bmson: an out-of-table x on the same pulse as a playable note of its sound channel is dropped like x = 0', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' },
        sound_channels: [
          {
            name: 'sample.wav',
            notes: [
              { x: 1, y: 0 },
              { x: 9, y: 0 },
            ],
          },
        ],
      }),
    );

    expect(json.events.map((event) => event.channel)).toEqual(['11']);
  });

  test('bmson: generic-Nkeys mode_hint generates a left-to-right positional map', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'generic-3keys' },
        sound_channels: [
          {
            name: 'sample.wav',
            notes: [
              { x: 1, y: 0 },
              { x: 2, y: 240 },
              { x: 3, y: 480 },
              { x: 4, y: 720 }, // outside the declared 3-key range
            ],
          },
        ],
      }),
    );

    // x=1..3 within the declared key count map to 11/12/13; x=4 falls outside the map, so it is a BGM note (01), as
    // beatoraja plays an x outside the key table.
    const sortedChannels = json.events
      .slice()
      .sort(
        (left, right) =>
          left.measure - right.measure || left.position[0] / left.position[1] - right.position[0] / right.position[1],
      )
      .map((event) => event.channel);
    expect(sortedChannels).toEqual(['11', '12', '13', '01']);
  });

  test('bmson: missing info.total defaults to 100 per the 1.0.0 spec', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' },
        sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
      }),
    );

    expect(json.metadata.total).toBe(100);
  });

  test('bmson: negative info.total is normalized to its absolute value per the 1.0.0 spec', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k', total: -260 },
        sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
      }),
    );

    // Spec: "If negative, take the absolute value." Both the bmson IR field and the unified `metadata.total` slot
    // surface the positive value so the gauge formula (`+TOTAL/N`) stays on the positive branch.
    expect(json.bmson.info.total).toBe(260);
    expect(json.metadata.total).toBe(260);
  });

  test('bmson: info.total = 0 is preserved (lifebar does not increase)', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k', total: 0 },
        sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
      }),
    );

    // Spec: "If 0, the lifebar doesn't increase." The abs normalization must not collapse 0 into the missing-default
    // (100) — the gauge formula sees baseGain = 0/N = 0 and emits no PG/GR rise.
    expect(json.bmson.info.total).toBe(0);
    expect(json.metadata.total).toBe(0);
  });

  test('bmson: explicit info.total wins over the spec default', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k', total: 250 },
        sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
      }),
    );

    expect(json.metadata.total).toBe(250);
  });

  test('bmson: stop_events.duration is converted from pulses-at-resolution to BMS 1/192-measure units', () => {
    // Spec: `duration` is in pulses at the chart's `resolution`. BMS-side timing reads `resources.stop[key]` through
    // the `(value / 192) × (240/bpm)` formula expecting 1/192-measure units (= 48 per beat). Parser conversion: `pulses
    // × 48 / resolution`. Default resolution=240 → 1 beat (240 pulses) = 48 BMS units; without the conversion we'd see
    // the raw 240 and the formula would produce a 5× over-long stop.
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' },
        sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
        stop_events: [{ y: 240, duration: 240 }],
      }),
    );

    const stopKeys = Object.keys(json.resources.stop);
    expect(stopKeys).toHaveLength(1);
    expect(json.resources.stop[stopKeys[0]!]).toBeCloseTo(48, 6);
  });

  test('bmson: non-positive info.judge_rank is dropped so the consumer falls back to the spec default', () => {
    // bmson 1.0.0 spec — `judge_rank`'s text frames the value as a width relative to the player's default ("smaller
    // than 100" / "larger than 100"). 0 / negative inputs would imply a zero-width or inverted window — meaningless.
    // The parser drops the field so `resolveBmsonJudgeRankPercent` falls back to the spec default of 100.
    const negative = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k', judge_rank: -50 },
        sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
      }),
    );
    expect(negative.bmson.info.judgeRank).toBeUndefined();
    expect(negative.metadata.rank).toBeUndefined();

    const zero = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k', judge_rank: 0 },
        sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
      }),
    );
    expect(zero.bmson.info.judgeRank).toBeUndefined();
    expect(zero.metadata.rank).toBeUndefined();
  });

  test('bmson: positive info.judge_rank flows through unchanged', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k', judge_rank: 75 },
        sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
      }),
    );
    expect(json.bmson.info.judgeRank).toBe(75);
    expect(json.metadata.rank).toBe(75);
  });

  test('bmson: negative info.level is treated as invalid and dropped per the 1.0.0 spec', () => {
    // Spec: "level must be ≥ 0. Negative values may be regarded as invalid by a player." We choose the "invalid → drop"
    // branch so the UI shows no level rather than a misleading negative number, and so re-stringifying doesn't preserve
    // the bad value.
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k', level: -3 },
        sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
      }),
    );

    expect(json.bmson.info.level).toBeUndefined();
    expect(json.metadata.playLevel).toBeUndefined();
  });

  test('bmson: non-integer info.level is floored per the unsigned-long spec type', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k', level: 7.8 },
        sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
      }),
    );

    expect(json.bmson.info.level).toBe(7);
    expect(json.metadata.playLevel).toBe(7);
  });

  test('bmson: zero info.level is preserved (a valid unsigned-long)', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k', level: 0 },
        sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
      }),
    );

    expect(json.bmson.info.level).toBe(0);
    expect(json.metadata.playLevel).toBe(0);
  });

  test('bmson: subartists entries get role/name halves trimmed at parse time', () => {
    // bmson 1.0.0 spec SHOULD — "Implementers should trim the spaces before and after `key` and `value` in subartists."
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: {
          init_bpm: 120,
          resolution: 240,
          mode_hint: 'beat-7k',
          subartists: ['  illust  :  foo  ', 'OBJ:bar', '  trimmed  ', ':  bare  ', 'role:'],
        },
        sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
      }),
    );

    expect(json.bmson.info.subartists).toEqual([
      // "  illust  :  foo  " → "illust:foo" (role and name both trimmed)
      'illust:foo',
      // Already-tidy entries pass through unchanged.
      'OBJ:bar',
      // Colon-less entries get their outer whitespace trimmed.
      'trimmed',
      // Leading-colon (no role) collapses to the bare name.
      'bare',
      // Trailing-colon (empty name) is preserved as `role:`.
      'role:',
    ]);
  });

  test('bmson: missing info.init_bpm throws — spec calls this a fatal error', () => {
    expect(() =>
      parseBmson(
        JSON.stringify({
          version: '1.0.0',
          info: { resolution: 240, mode_hint: 'beat-7k' }, // init_bpm omitted
          sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
        }),
      ),
    ).toThrow(/init_bpm/i);
  });

  test('bmson: zero / negative info.init_bpm also throws (no usable tempo anchor)', () => {
    expect(() =>
      parseBmson(
        JSON.stringify({
          version: '1.0.0',
          info: { init_bpm: 0, resolution: 240, mode_hint: 'beat-7k' },
          sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
        }),
      ),
    ).toThrow(/init_bpm/i);

    expect(() =>
      parseBmson(
        JSON.stringify({
          version: '1.0.0',
          info: { init_bpm: -120, resolution: 240, mode_hint: 'beat-7k' },
          sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
        }),
      ),
    ).toThrow(/init_bpm/i);
  });

  test('bmson: missing lines does NOT set the barline-suppress flag (default 4/4 barlines apply)', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' },
        sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
      }),
    );

    expect(json.bmson.barlinesSuppressed).toBeUndefined();
  });

  test('bmson: lines: [] sets the barline-suppress flag per the 100 % minimoo-G effect', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' },
        lines: [],
        sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
      }),
    );

    expect(json.bmson.barlinesSuppressed).toBe(true);
  });

  test('bmson: non-empty lines does NOT set the barline-suppress flag', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' },
        lines: [{ y: 0 }, { y: 960 }],
        sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
      }),
    );

    expect(json.bmson.barlinesSuppressed).toBeUndefined();
  });

  test('bmson: stop_events.duration scales with non-default resolution', () => {
    // Same beat-length stop authored at resolution=480 takes duration=480 pulses (still 1 beat). Conversion remains 48
    // BMS units regardless.
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 480, mode_hint: 'beat-7k' },
        sound_channels: [{ name: 's.wav', notes: [{ x: 1, y: 0 }] }],
        stop_events: [{ y: 480, duration: 480 }],
      }),
    );

    const stopKeys = Object.keys(json.resources.stop);
    expect(stopKeys).toHaveLength(1);
    expect(json.resources.stop[stopKeys[0]!]).toBeCloseTo(48, 6);
  });

  test('bmson: info.ln_type and notes[].t are preserved in the IR (beatoraja extension)', () => {
    const document = {
      version: '1.0.0',
      info: { title: 'LN Type', init_bpm: 120, ln_type: 2 },
      sound_channels: [
        {
          name: 'a.wav',
          notes: [
            { x: 1, y: 0, l: 240, t: 3 },
            { x: 2, y: 480, l: 240 },
            { x: 3, y: 960, l: 0, t: 2 }, // t on a non-long note is dropped (only meaningful when l > 0)
            { x: 4, y: 1440, l: 240, t: 9 }, // out-of-range t is dropped
          ],
        },
      ],
    };
    const json = parseBmson(JSON.stringify(document));

    expect(json.bmson.info.lnType).toBe(2);
    const byChannel = new Map(json.events.map((event) => [event.channel, event]));
    expect(byChannel.get('11')?.bmson?.t).toBe(3);
    expect(byChannel.get('12')?.bmson?.t).toBeUndefined();
    expect(byChannel.get('13')?.bmson?.t).toBeUndefined();
    expect(byChannel.get('14')?.bmson?.t).toBeUndefined();

    // JSON round-trip keeps the per-note type and the chart-level type.
    const reparsed = parseChart(JSON.stringify(json), 'json');
    expect(reparsed.bmson.info.lnType).toBe(2);
    expect(reparsed.events.find((event) => event.channel === '11')?.bmson?.t).toBe(3);
  });

  test('bmson: KaleidBeat reads ln_type and t 4 as HLN', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, ln_type: 4 },
        sound_channels: [{ name: 'a.wav', notes: [{ x: 1, y: 0, l: 240, t: 4 }] }],
      }),
    );
    expect(json.bmson.info.lnType).toBe(4);
    expect(json.events.find((event) => event.channel === '11')?.bmson?.t).toBe(4);
    const reparsed = parseChart(JSON.stringify(json), 'json');
    expect(reparsed.bmson.info.lnType).toBe(4);
    expect(reparsed.events.find((event) => event.channel === '11')?.bmson?.t).toBe(4);
  });

  test('bmson: mine_channels become mines and key_channels become invisible notes through the mode_hint lane map', async () => {
    const json = await parseChartFile(resolve(rootDir, 'test/fixtures/bmson-mine-key-channels.bmson'));

    const mineEvents = json.events.filter((event) => event.channel.startsWith('D') || event.channel.startsWith('E'));
    expect(mineEvents).toHaveLength(3);
    // x=1 → 11 (1P key 1) → mine D1
    expect(mineEvents[0].channel).toBe('D1');
    expect(mineEvents[0].bmson?.damage).toBe(0);
    // x=6 → 18 (1P key 6) → mine D8
    expect(mineEvents[1].channel).toBe('D8');
    expect(mineEvents[1].bmson?.damage).toBe(50);
    // x=8 → 16 (1P scratch) → mine D6
    expect(mineEvents[2].channel).toBe('D6');
    expect(mineEvents[2].bmson?.damage).toBe(100);
    // The mine WAV is registered after the sound_channels and key_channels blocks.
    expect(json.resources.wav['04']).toBe('wrong.wav');
    expect(mineEvents.every((event) => event.value === '04')).toBe(true);

    // key_channels are beatoraja's hidden notes: invisible objects on the same lanes, never mines.
    const invisibleEvents = json.events.filter((event) => /^[34]/.test(event.channel));
    expect(invisibleEvents.map((event) => event.channel)).toEqual(['32', '36']);
    expect(json.resources.wav['03']).toBe('hidden.wav');
  });

  test('bmson: key_channels only execute x / y while unused damage, l and c remain opaque', () => {
    const json = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' },
        sound_channels: [{ name: 'key.wav', notes: [{ x: 1, y: 0 }] }],
        key_channels: [
          {
            name: 'hidden.wav',
            notes: [
              { x: 1, y: 240, l: 240, c: true, damage: 30 },
              { x: 0, y: 480 },
            ],
          },
        ],
        mine_channels: [
          {
            name: 'mine.wav',
            notes: [
              { x: 2, y: 480, l: 240, c: true },
              { x: 0, y: 720 },
            ],
          },
        ],
      }),
    );

    // A lane-less (`x` 0) hidden note or mine has nowhere to go and is dropped, as in beatoraja.
    expect(json.events.filter((event) => event.channel !== '11')).toEqual([
      {
        measure: 0,
        channel: '31',
        position: [240, 960],
        value: '02',
        bmson: { extraFields: { l: 240, c: true, damage: 30 } },
      },
      { measure: 0, channel: 'D2', position: [480, 960], value: '03', bmson: { extraFields: { l: 240, c: true } } },
    ]);
    for (const event of json.events) {
      expect(event.bmson?.l).toBeUndefined();
      expect(event.bmson?.c).toBeUndefined();
      expect(event.bmson?.damage).toBeUndefined();
    }
  });

  test('JSON: normalizes bms/bmson extensions, ignores deprecated bms.lnObj, and rejects invalid positions', () => {
    const parsed = parseChart(
      JSON.stringify({
        format: BMS_JSON_FORMAT,
        sourceFormat: 'json',
        metadata: { bpm: 120, extras: {} },
        resources: { wav: {}, bmp: {}, bpm: {}, stop: {}, text: {} },
        measures: [],
        events: [],
        bms: {
          preview: 'preview.ogg',
          lnType: '2',
          lnMode: '1',
          lnObj: 'yy',
          lnObjs: ['zz'],
          volWAV: '90',
          defExRank: '100.5',
          player: '2',
          pathWAV: 'sounds/',
          baseBPM: '145.5',
          stp: ['001.240', 120, '002.120'],
          option: 'HS',
          changeOption: {
            1: 'MIRROR',
          },
          wavCmd: 'legacy',
          exRank: {
            1: 120,
            ab: '70,55,40,25',
          },
          argb: {
            a: 'FF000000',
          },
          exWAV: {
            1: 'extended.wav',
          },
          exBMP: {
            2: 'extended.bmp',
          },
          bga: {
            3: '01',
          },
          scroll: {
            1: '0.5',
          },
          speed: {
            1: '1.5',
          },
          poorBGA: '02',
          swBGA: {
            4: '03',
          },
          videoFile: 'movie.mp4',
          midiFile: 'song.mid',
          materials: 'materials.def',
          divideProp: 'lane=2',
          charset: 'Shift_JIS',
          sourceLines: [
            { kind: 'header', command: 'title', value: 'Roundtrip' },
            {
              kind: 'object',
              measure: 1,
              channel: '1a',
              events: [{ measure: 1, channel: '1a', position: [0, 2], value: '01' }],
            },
          ],
          controlFlow: [
            { kind: 'directive', command: 'random', value: 2 },
            {
              kind: 'object',
              measure: 1,
              channel: '1a',
              events: [{ measure: 1, channel: '1a', position: [0, 2], value: '01' }],
            },
          ],
        },
        bmson: {
          version: '1.0.1',
          lines: [960, { y: 0 }, -100, { y: 1680 }],
          info: { resolution: 480 },
          bpm_events: [{ y: 240.4, bpm: 150 }],
          stop_events: [{ y: 960.2, duration: 48 }],
          sound_channels: [
            {
              name: 'sample.wav',
              notes: [{ x: 1.9, y: 0.2, l: 240.8, c: true }],
            },
          ],
        },
      }),
      'json',
    );

    expect(parsed.bmson.version).toBe('1.0.1');
    expect(parsed.bmson.info.resolution).toBe(480);
    expect(parsed.preservation.bmson.lines).toEqual([0, 960, 1680]);
    expect(parsed.bms.preview).toBe('preview.ogg');
    expect(parsed.bms.lnType).toBe(2);
    expect(parsed.bms.lnMode).toBe(1);
    expect(parsed.bms.lnObjs).toEqual(['ZZ']);
    expect(parsed.bms.lnObjs).not.toContain('YY');
    expect(parsed.bms.volWAV).toBe(90);
    expect(parsed.bms.defExRank).toBe(100.5);
    expect(parsed.bms.player).toBe(2);
    expect(parsed.bms.pathWAV).toBe('sounds/');
    expect(parsed.bms.baseBPM).toBe(145.5);
    expect(parsed.bms.stp).toEqual(['001.240', '002.120']);
    expect(parsed.bms.option).toBe('HS');
    expect(parsed.bms.changeOption['01']).toBe('MIRROR');
    expect(parsed.bms.wavCmd).toBe('legacy');
    expect(parsed.bms.exRank['01']).toBe('120');
    expect(parsed.bms.exRank.AB).toBe('70,55,40,25');
    expect(parsed.bms.argb['0A']).toBe('FF000000');
    expect(parsed.bms.exWAV['01']).toBe('extended.wav');
    expect(parsed.bms.exBMP['02']).toBe('extended.bmp');
    expect(parsed.bms.bga['03']).toBe('01');
    expect(parsed.bms.scroll['01']).toBe(0.5);
    expect(parsed.bms.speed['01']).toBe(1.5);
    expect(parsed.bms.poorBGA).toBe('02');
    expect(parsed.bms.swBGA['04']).toBe('03');
    expect(parsed.bms.videoFile).toBe('movie.mp4');
    expect(parsed.bms.midiFile).toBe('song.mid');
    expect(parsed.bms.materials).toBe('materials.def');
    expect(parsed.bms.divideProp).toBe('lane=2');
    expect(parsed.bms.charset).toBe('Shift_JIS');
    expect(parsed.preservation.bms.sourceLines).toEqual([
      { kind: 'header', command: 'TITLE', value: 'Roundtrip' },
      {
        kind: 'object',
        measure: 1,
        channel: '1A',
        events: [{ measure: 1, channel: '1A', position: [0, 2], value: '01' }],
        measureLength: undefined,
      },
    ]);
    expect(parsed.bms.controlFlow).toEqual([
      { kind: 'directive', command: 'RANDOM', value: '2' },
      {
        kind: 'object',
        measure: 1,
        channel: '1A',
        events: [{ measure: 1, channel: '1A', position: [0, 2], value: '01' }],
        measureLength: undefined,
      },
    ]);
    expect(parsed.preservation.bmson.bpmEvents).toEqual([{ y: 240, bpm: 150 }]);
    expect(parsed.preservation.bmson.stopEvents).toEqual([{ y: 960, duration: 48 }]);
    expect(parsed.preservation.bmson.soundChannels).toEqual([
      {
        name: 'sample.wav',
        notes: [{ x: 1, y: 0, l: 240, c: true }],
      },
    ]);

    expect(() =>
      parseChart(
        JSON.stringify({
          format: BMS_JSON_FORMAT,
          sourceFormat: 'json',
          metadata: { bpm: 120, extras: {} },
          resources: { wav: {}, bmp: {}, bpm: {}, stop: {}, text: {} },
          measures: [],
          events: [{ measure: 0, channel: '11', value: '01' }],
        }),
        'json',
      ),
    ).toThrow(/position \[numerator, denominator\] is required/);
  });

  test('JSON: migrates legacy metadata.extras extension headers to bms extensions', () => {
    const parsed = parseChart(
      JSON.stringify({
        format: BMS_JSON_FORMAT,
        sourceFormat: 'json',
        metadata: {
          bpm: 120,
          extras: {
            PREVIEW: 'preview.ogg',
            LNTYPE: '1',
            LNMODE: '2',
            LNOBJ: 'zz',
            VOLWAV: '70',
            DEFEXRANK: '120',
            PLAYER: '1',
            PATH_WAV: 'sounds/',
            BASEBPM: '150',
            STP: '001.240',
            OPTION: 'HS',
            CHANGEOPTION01: 'MIRROR',
            WAVCMD: 'legacy',
            EXRANK01: '100,80,60,40',
            ARGB0A: 'FF000000',
            EXWAV01: 'extended.wav',
            EXBMP0A: 'extended.bmp',
            BGA01: '01',
            SCROLL01: '1.25',
            SPEED01: '1.5',
            POORBGA: '02',
            SWBGA01: '03',
            VIDEOFILE: 'movie.mp4',
            MIDIFILE: 'song.mid',
            MATERIALS: 'materials.def',
            DIVIDEPROP: 'lane=2',
            CHARSET: 'Shift_JIS',
            CUSTOM: 'ok',
          },
        },
        resources: { wav: {}, bmp: {}, bpm: {}, stop: {}, text: {} },
        measures: [],
        events: [],
        bms: {
          controlFlow: [],
        },
        bmson: {
          lines: [],
          info: {},
        },
      }),
      'json',
    );

    expect(parsed.bms.preview).toBe('preview.ogg');
    expect(parsed.bms.lnType).toBe(1);
    expect(parsed.bms.lnMode).toBe(2);
    expect(parsed.bms.lnObjs).toEqual(['ZZ']);
    expect(parsed.bms.volWAV).toBe(70);
    expect(parsed.bms.defExRank).toBe(120);
    expect(parsed.bms.player).toBe(1);
    expect(parsed.bms.pathWAV).toBe('sounds/');
    expect(parsed.bms.baseBPM).toBe(150);
    expect(parsed.bms.stp).toEqual(['001.240']);
    expect(parsed.bms.option).toBe('HS');
    expect(parsed.bms.changeOption['01']).toBe('MIRROR');
    expect(parsed.bms.wavCmd).toBe('legacy');
    expect(parsed.bms.exRank['01']).toBe('100,80,60,40');
    expect(parsed.bms.argb['0A']).toBe('FF000000');
    expect(parsed.bms.exWAV['01']).toBe('extended.wav');
    expect(parsed.bms.exBMP['0A']).toBe('extended.bmp');
    expect(parsed.bms.bga['01']).toBe('01');
    expect(parsed.bms.scroll['01']).toBe(1.25);
    expect(parsed.bms.speed['01']).toBe(1.5);
    expect(parsed.bms.poorBGA).toBe('02');
    expect(parsed.bms.swBGA['01']).toBe('03');
    expect(parsed.bms.videoFile).toBe('movie.mp4');
    expect(parsed.bms.midiFile).toBe('song.mid');
    expect(parsed.bms.materials).toBe('materials.def');
    expect(parsed.bms.divideProp).toBe('lane=2');
    expect(parsed.bms.charset).toBe('Shift_JIS');
    expect(parsed.metadata.extras.CUSTOM).toBe('ok');
    expect(parsed.metadata.extras.MIDIFILE).toBeUndefined();
    expect(parsed.metadata.extras.LNTYPE).toBeUndefined();
  });

  test('JSON: normalizes and imports bmson extensions (info/bga/notes.l/c)', () => {
    const parsed = parseChart(
      JSON.stringify({
        format: BMS_JSON_FORMAT,
        sourceFormat: 'json',
        metadata: { bpm: 120, extras: {} },
        resources: { wav: {}, bmp: {}, bpm: {}, stop: {}, text: {} },
        measures: [],
        events: [{ measure: 0, channel: '11', position: [0, 1], value: '01', bmson: { l: 240.8, c: true } }],
        bms: {
          controlFlow: [],
          exRank: {},
          argb: {},
        },
        bmson: {
          version: '1.0.0',
          lines: [0, 960],
          info: {
            resolution: 240.5,
            chart_name: 'NORMAL',
            mode_hint: 'beat-5k',
            judge_rank: 110,
            total: 320,
            back_image: 'back.png',
            eyecatch_image: 'eye.png',
            banner_image: 'banner.png',
            preview_music: 'preview.ogg',
            subartists: ['Sub'],
          },
          bga: {
            bga_header: [{ id: 1.8, name: 'base.png' }],
            bga_events: [{ y: 0.4, id: 1.1 }],
            layer_events: [{ y: 240.9, id: 2.2 }],
            poor_events: [{ y: 480.2, id: 3.3 }],
          },
        },
      }),
      'json',
    );

    expect(parsed.events[0].bmson).toEqual({ l: 240, c: true });
    expect(parsed.bmson.info.resolution).toBe(240);
    expect(parsed.bmson.info.chartName).toBe('NORMAL');
    expect(parsed.bmson.info.modeHint).toBe('beat-5k');
    expect(parsed.bmson.info.judgeRank).toBe(110);
    expect(parsed.bmson.info.total).toBe(320);
    expect(parsed.bmson.info.backImage).toBe('back.png');
    expect(parsed.bmson.info.eyecatchImage).toBe('eye.png');
    expect(parsed.bmson.info.bannerImage).toBe('banner.png');
    expect(parsed.bmson.info.previewMusic).toBe('preview.ogg');
    expect(parsed.bmson.info.subartists).toEqual(['Sub']);
    expect(parsed.bmson.bga.header).toEqual([{ id: 1, name: 'base.png' }]);
    expect(parsed.bmson.bga.events).toEqual([{ y: 0, id: 1 }]);
    expect(parsed.bmson.bga.layerEvents).toEqual([{ y: 240, id: 2 }]);
    expect(parsed.bmson.bga.poorEvents).toEqual([{ y: 480, id: 3 }]);
  });

  test('BMS: defaults to base 36 — `#WAV0a` and `#WAV0A` collapse to the same key', () => {
    const parsed = parseChart(['#WAV0a lower.wav', '#WAV0A upper.wav', '#00111:0a', ''].join('\n'));

    // Default base is 36 — the field should not be set on the JSON.
    expect(parsed.bms.base).toBeUndefined();
    // Both registrations target the uppercased key; last-write wins.
    expect(parsed.resources.wav['0A']).toBe('upper.wav');
    expect(parsed.resources.wav['0a']).toBeUndefined();
    // The channel-stream `0a` token is also folded.
    expect(parsed.events).toContainEqual({
      measure: 1,
      channel: '11',
      position: [0, 1],
      value: '0A',
    });
  });

  test('BMS: `#BASE 62` preserves case for indexed-header keys and channel-stream tokens', async () => {
    const parsed = await parseChartFile(resolve(rootDir, 'test/fixtures/base62-ids.bms'));

    // Base-62 mode is recorded on the JSON.
    expect(parsed.bms.base).toBe(62);
    // Lowercase / uppercase / mixed-case IDs all live in distinct slots.
    expect(parsed.resources.wav['0a']).toBe('sample.wav');
    expect(parsed.resources.wav['0A']).toBe('branch.wav');
    expect(parsed.resources.wav['Zz']).toBe('sample.wav');
    // Channel-stream tokens carry the same case-preserved IDs into events.
    expect(parsed.events.filter((event) => event.measure === 4)).toEqual([
      { measure: 4, channel: '11', position: [0, 3], value: '0a' },
      { measure: 4, channel: '11', position: [1, 3], value: '0A' },
      { measure: 4, channel: '11', position: [2, 3], value: 'Zz' },
    ]);
    // The `#BASE` directive itself is consumed — never leaks into extras.
    expect(parsed.metadata.extras.BASE).toBeUndefined();
  });

  test('BMS: `#BASE 36` is treated as the default and clears any prior base-62 hint', () => {
    const parsed = parseChart(['#BASE 36', '#WAV0a lower.wav', ''].join('\n'));

    // Explicit base-36 still elides the field (default).
    expect(parsed.bms.base).toBeUndefined();
    expect(parsed.resources.wav['0A']).toBe('lower.wav');
  });

  test('BMS: `#BASE 62` after the first object line still applies to the whole file, as in beatoraja', () => {
    const parsed = parseChart(['#WAV0a lower.wav', '#00111:0a', '#BASE 62', ''].join('\n'));

    // beatoraja's BMSDecoder reads `#BASE` in a separate pass over the whole file before decoding, so its position does
    // not matter.
    expect(parsed.bms.base).toBe(62);
    expect(parsed.resources.wav['0a']).toBe('lower.wav');
    expect(parsed.events.map((event) => event.value)).toEqual(['0a']);
  });

  test('BMS: the last `#BASE` in the file wins, as in beatoraja', () => {
    expect(parseChart(['#BASE 62', '#00111:0a', '#BASE 36', ''].join('\n')).bms.base).toBeUndefined();
    expect(parseChart(['#BASE 36', '#00111:0a', '#BASE 62', ''].join('\n')).bms.base).toBe(62);
    // A `#BASE` line inside a control-flow block counts too: beatoraja's pre-pass does not evaluate `#IF`.
    expect(parseChart(['#RANDOM 2', '#IF 2', '#BASE 62', '#ENDIF', '#00111:0a', ''].join('\n')).bms.base).toBe(62);
  });

  test('BMS: `#BASE 62` preserves case for indexed-headers inside #RANDOM / #IF blocks', () => {
    const parsed = parseChart(
      ['#BASE 62', '#RANDOM 1', '#IF 1', '#WAV0a lower.wav', '#WAV0A upper.wav', '#ENDIF', '#ENDRANDOM', ''].join('\n'),
    );
    expect(parsed.bms.base).toBe(62);

    // The control-flow capture stack stores both `command` (uppercased canonical form) and `commandRaw` (case-preserved
    // original) so the lowercase `0a` ID survives the replay.
    const wavEntries = parsed.bms.controlFlow.filter(
      (entry) => entry.kind === 'header' && entry.command.startsWith('WAV'),
    );
    expect(wavEntries).toHaveLength(2);
    const lowerEntry = wavEntries.find((entry) => entry.kind === 'header' && entry.commandRaw === 'WAV0a');
    expect(lowerEntry).toBeDefined();

    // Resolving the control flow under a deterministic random value applies the IF block; the resolved chart should now
    // carry both case variants in `wav` as separate slots.
    const resolved = resolveBMSControlFlow(parsed, { random: () => 0 });
    expect(resolved.resources.wav['0a']).toBe('lower.wav');
    expect(resolved.resources.wav['0A']).toBe('upper.wav');
  });

  test('decodeBMSText: honors #CHARSET UTF-8 even when shift_jis would also parse', () => {
    // The chart is authored in UTF-8 with the directive at the top. Without `#CHARSET`, the auto-detect path would
    // still reach UTF-8 here (no byte hits the 0x80+ shift_jis lead range), so we deliberately include a UTF-8 byte
    // sequence (`éclair` → `é` = 0xC3 0xA9) that decodes garbled under shift_jis. Honoring the directive yields the
    // correct accented form.
    const utf8Bytes = new TextEncoder().encode('#CHARSET UTF-8\n#TITLE éclair\n#ARTIST foo\n');
    const decoded = decodeBMSText(utf8Bytes);
    expect(decoded.encoding).toBe('utf8');
    expect(decoded.text).toContain('#TITLE éclair');
  });

  test('decodeBMSText: falls back to shift_jis default when no #CHARSET is declared', () => {
    // No directive, only shift_jis bytes (`「テスト」` = typical Japanese kana / brackets, well-formed in shift_jis but
    // garbled under UTF-8). The decoder should pick shift_jis automatically.
    const sjisBytes = new Uint8Array([
      0x23, 0x54, 0x49, 0x54, 0x4c, 0x45, 0x20, 0x83, 0x65, 0x83, 0x58, 0x83, 0x67, 0x0a,
    ]); // "#TITLE テスト\n" in Shift_JIS
    const decoded = decodeBMSText(sjisBytes);
    expect(decoded.encoding).toBe('shift_jis');
    expect(decoded.text).toContain('テスト');
  });

  test('decodeBMSText: detects a Korean EUC-KR chart, as beatoraja and Bemuse do', () => {
    // "#TITLE 한국 노래\n#ARTIST 가수\n#BPM 150\n#00111:01\n" in EUC-KR (KS X 1001).
    const eucKrBytes = new Uint8Array([
      35, 84, 73, 84, 76, 69, 32, 199, 209, 177, 185, 32, 179, 235, 183, 161, 10, 35, 65, 82, 84, 73, 83, 84, 32, 176,
      161, 188, 246, 10, 35, 66, 80, 77, 32, 49, 53, 48, 10, 35, 48, 48, 49, 49, 49, 58, 48, 49, 10,
    ]);
    const decoded = decodeBMSText(eucKrBytes);
    expect(decoded.encoding).toBe('euc-kr');
    const parsed = parseChart(decoded.text);
    expect(parsed.metadata.title).toBe('한국 노래');
    expect(parsed.metadata.artist).toBe('가수');
  });

  test('decodeBMSText: honors #CHARSET EUC-KR / CP949', () => {
    const directive = new TextEncoder().encode('#CHARSET CP949\n');
    const title = new Uint8Array([35, 84, 73, 84, 76, 69, 32, 199, 209, 177, 185, 10]); // "#TITLE 한국\n"
    const merged = new Uint8Array(directive.length + title.length);
    merged.set(directive, 0);
    merged.set(title, directive.length);
    const decoded = decodeBMSText(merged);
    expect(decoded.encoding).toBe('euc-kr');
    expect(decoded.text).toContain('#TITLE 한국');
  });

  test('decodeBMSText: does not read half-width katakana Shift_JIS that is not Hangul-shaped as EUC-KR', () => {
    // "#TITLE ﾃﾞﾝﾜ\n#00111:01\n" in Shift_JIS. These bytes also form valid EUC-KR pairs, but one of the two is a
    // Hanja, which Korean chart text does not look like.
    const sjisBytes = new Uint8Array([
      35, 84, 73, 84, 76, 69, 32, 195, 222, 221, 220, 10, 35, 48, 48, 49, 49, 49, 58, 48, 49, 10,
    ]);
    expect(decodeBMSText(sjisBytes).encoding).not.toBe('euc-kr');
  });

  test('decodeBMSText: #CHARSET shift_jis with non-ASCII title surfaces the kana', () => {
    // Same shift_jis content as above but with the directive explicitly set. The directive should drive the decode path
    // even though autodetect would also pick shift_jis, ensuring deterministic decoding when the chart author declares
    // an encoding.
    const directive = '#CHARSET Shift_JIS\n';
    const directiveBytes = new TextEncoder().encode(directive);
    const titleBytes = new Uint8Array([
      0x23, 0x54, 0x49, 0x54, 0x4c, 0x45, 0x20, 0x83, 0x65, 0x83, 0x58, 0x83, 0x67, 0x0a,
    ]); // "#TITLE テスト\n" in Shift_JIS
    const merged = new Uint8Array(directiveBytes.length + titleBytes.length);
    merged.set(directiveBytes, 0);
    merged.set(titleBytes, directiveBytes.length);
    const decoded = decodeBMSText(merged);
    expect(decoded.encoding).toBe('shift_jis');
    expect(decoded.text).toContain('テスト');
  });

  test('decodeUTF8Text: decodes UTF-8 bytes and strips a leading BOM', () => {
    const withBOM = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('#TITLE éclair\n')]);
    expect(decodeUTF8Text(withBOM)).toBe('#TITLE éclair\n');
    expect(decodeUTF8Text(new TextEncoder().encode('#TITLE plain\n'))).toBe('#TITLE plain\n');
  });

  test('decodeBMSText: decodes UTF-16LE charts via their BOM', () => {
    const source = '#TITLE てすと\n#BPM 150\n#00111:01\n';
    const bytes = new Uint8Array(Buffer.from(`﻿${source}`, 'utf16le'));
    const decoded = decodeBMSText(bytes);
    expect(decoded.encoding).toBe('utf-16le');
    const parsed = parseChart(decoded.text);
    expect(parsed.metadata.title).toBe('てすと');
    expect(parsed.metadata.bpm).toBe(150);
    expect(parsed.events).toHaveLength(1);
  });

  test('decodeBMSText: decodes UTF-16BE charts via their BOM', () => {
    const source = '#TITLE てすと\n#BPM 150\n#00111:01\n';
    const littleEndian = Buffer.from(`﻿${source}`, 'utf16le');
    const bytes = new Uint8Array(littleEndian.length);
    for (let index = 0; index < littleEndian.length; index += 2) {
      bytes[index] = littleEndian[index + 1]!;
      bytes[index + 1] = littleEndian[index]!;
    }
    const decoded = decodeBMSText(bytes);
    expect(decoded.encoding).toBe('utf-16be');
    expect(parseChart(decoded.text).metadata.title).toBe('てすと');
  });

  test('decodeBMSText: detects BOM-less UTF-8 via strict validation', () => {
    const bytes = new TextEncoder().encode('#TITLE 灼熱\n#BPM 150\n#00111:01\n');
    const decoded = decodeBMSText(bytes);
    expect(decoded.encoding).toBe('utf8');
    expect(parseChart(decoded.text).metadata.title).toBe('灼熱');
  });

  test('decodeBMSText: scores BOM-less EUC-JP charts as euc-jp', () => {
    // "テスト" in EUC-JP (A5C6 A5B9 A5C8) — invalid as strict UTF-8, half-width-kana garbage under shift_jis, clean
    // kana under euc-jp, so the scoring walk must land on euc-jp.
    const eucTitle = new Uint8Array([0xa5, 0xc6, 0xa5, 0xb9, 0xa5, 0xc8]);
    const head = new TextEncoder().encode('#TITLE ');
    const tail = new TextEncoder().encode('\n#BPM 150\n#00111:01\n');
    const bytes = new Uint8Array([...head, ...eucTitle, ...tail]);
    const decoded = decodeBMSText(bytes);
    expect(decoded.encoding).toBe('euc-jp');
    expect(parseChart(decoded.text).metadata.title).toBe('テスト');
  });

  test('decodeBMSText: scores only the non-ASCII lines per candidate, and returns the whole file decoded', () => {
    // CRLF Shift_JIS with many ASCII-only lines: those read the same under every candidate, so they are counted once,
    // and the result is still the whole file decoded with the winning candidate.
    const ascii = (text: string) => [...new TextEncoder().encode(text)];
    const bytes = new Uint8Array([
      ...ascii('#TITLE '),
      0x83,
      0x65,
      0x83,
      0x58,
      0x83,
      0x67, // テスト
      ...ascii('\r\n#BPM 150\r\n'),
      ...Array.from({ length: 40 }, (_, index) => ascii(`#0${String(index).padStart(2, '0')}11:0101\r\n`)).flat(),
      ...ascii('#GENRE '),
      0x83,
      0x65, // テ, on the last line with no line break after it
    ]);
    const decoded = decodeBMSText(bytes);
    expect(decoded.encoding).toBe('shift_jis');
    expect(decoded.text).toBe(new TextDecoder('shift_jis').decode(bytes));
    const parsed = parseChart(decoded.text);
    expect(parsed.metadata.title).toBe('テスト');
    expect(parsed.metadata.genre).toBe('テ');
  });
});

/** Channels of `events` in chart-time order. */
function sortEventsByTime(events: readonly BeMusicEvent[]): string[] {
  return events
    .slice()
    .sort(
      (left, right) =>
        left.measure - right.measure || left.position[0] / left.position[1] - right.position[0] / right.position[1],
    )
    .map((event) => event.channel);
}

describe('#WAV and #EXWAV share a slot, the later line winning as in nanasigroove (#1197)', () => {
  test('a later #WAV redefines the EXWAV and a later #EXWAV takes the slot back', () => {
    const later = parseChart(['#EXWAV01 v -600 ex.wav', '#WAV01 plain.wav', '#00111:01', ''].join('\n'));
    expect(later.bms.exWAVOverridden).toEqual(['01']);
    expect(later.bms.exWAV['01']).toBe('v -600 ex.wav');
    const back = parseChart(['#EXWAV01 v -600 ex.wav', '#WAV01 plain.wav', '#EXWAV01 v -300 ex2.wav', ''].join('\n'));
    expect(back.bms.exWAVOverridden).toBeUndefined();
    expect(
      parseChart(['#WAV01 plain.wav', '#EXWAV01 v -600 ex.wav', ''].join('\n')).bms.exWAVOverridden,
    ).toBeUndefined();
  });

  test('file order decides across control flow, as for any shared definition', () => {
    const source = (...lines: string[]) =>
      resolveBMSControlFlow(parseChart(['#RANDOM 1', '#IF 1', ...lines, ''].join('\n')), { random: () => 0 });
    // A branch #WAV after a top-level #EXWAV is applied and redefines it.
    const branchWAV = resolveBMSControlFlow(
      parseChart(['#EXWAV01 v -600 ex.wav', '#RANDOM 1', '#IF 1', '#WAV01 plain.wav', '#ENDIF', ''].join('\n')),
      { random: () => 0 },
    );
    expect(branchWAV.bms.exWAVOverridden).toEqual(['01']);
    // A branch #EXWAV before a later #WAV is redefined by it; the declaration stays as authored.
    const laterWAV = resolveBMSControlFlow(
      parseChart(['#RANDOM 1', '#IF 1', '#EXWAV01 v -600 ex.wav', '#ENDIF', '#WAV01 plain.wav', ''].join('\n')),
      { random: () => 0 },
    );
    expect(laterWAV.bms.exWAV['01']).toBe('v -600 ex.wav');
    expect(laterWAV.bms.exWAVOverridden).toEqual(['01']);
    expect(source('#WAV01 plain.wav', '#EXWAV01 v -600 ex.wav', '#ENDIF').bms.exWAVOverridden).toBeUndefined();
  });

  test('BMS: reads #CHARFILE as the character of the chart, in any case', () => {
    expect(parseChart('#CHARFILE chara/dancer.chp\n').bms.charFile).toBe('chara/dancer.chp');
    const lower = parseChart('#CharFile dancer.chp\n');
    expect(lower.bms.charFile).toBe('dancer.chp');
    expect(lower.metadata.extras.CHARFILE).toBeUndefined();
    expect(parseChart('#TITLE none\n').bms.charFile).toBeUndefined();
  });

  test('JSON: keeps charFile and moves a legacy CHARFILE extra into it', () => {
    const json = parseChart('#CHARFILE dancer.chp\n');
    expect(parseChart(JSON.stringify(json), 'json').bms.charFile).toBe('dancer.chp');
    const legacy = parseChart(
      JSON.stringify({
        format: BMS_JSON_FORMAT,
        sourceFormat: 'json',
        metadata: { bpm: 120, extras: { CHARFILE: 'old.chp' } },
      }),
      'json',
    );
    expect(legacy.bms.charFile).toBe('old.chp');
    expect(legacy.metadata.extras.CHARFILE).toBeUndefined();
  });
});
