import * as chartAPI from '@be-music/chart-model';
import { createEmptyJSON } from '@be-music/chart-source';
import type { DefineBenchmarkCase } from '../../../scripts/bench/exports.types.ts';
import { oncePerFixtures } from '../../../scripts/bench/once-per-fixtures.ts';

const resolvedLargeChart = oncePerFixtures((fixtures) =>
  chartAPI.resolveChart(fixtures.largeBmsJSON, { chartPath: 'sample.bms' }),
);

/** The events as a file writes them, a line per channel and measure, which is the order the parser sorts. */
const eventsInFileOrder = oncePerFixtures(({ largeBmsJSON }) => {
  const lines = new Map<string, typeof largeBmsJSON.events>();
  for (const event of largeBmsJSON.events) {
    const key = `${event.measure}/${event.channel}`;
    const line = lines.get(key);
    if (line === undefined) lines.set(key, [event]);
    else line.push(event);
  }
  return [...lines.values()].flat();
});

/** The large chart with its `#WAVxx` lines from the last id to the first. */
const reversedWAVChart = oncePerFixtures(({ largeBmsJSON }) => {
  const wavLines = Object.keys(largeBmsJSON.resources.wav)
    .sort()
    .reverse()
    .map((id) => ({ id }));
  return { ...largeBmsJSON, bms: { ...largeBmsJSON.bms, wavLines } };
});

/** Two `#WAVxx` lines of a branch, one in the middle of those outside it. */
const BENCH_BRANCH_WAV_LINES: Parameters<typeof chartAPI.mergeBranchWAVDeclarations>[1] = [
  { kind: 'header', command: 'WAV01', value: 'branch.wav', wavLinesAbove: 20 },
  { kind: 'header', command: 'WAV02', value: 'last.wav' },
];

/** The large chart with an `#EXWAV`, a `#WAVCMD` and a gain on every seventh of its 700 samples. */
const largeWAVChart = oncePerFixtures(({ largeBmsJSON }) => {
  const keys = Object.keys(largeBmsJSON.resources.wav).filter((_, index) => index % 7 === 0);
  return {
    ...largeBmsJSON,
    bms: {
      ...largeBmsJSON.bms,
      exWAV: Object.fromEntries(keys.map((key) => [key, `pvf 500 -600 48000 extended_${key}.wav`])),
      exWAVOverridden: keys.slice(0, 10),
      wavCmds: keys.flatMap((key) => [`00 ${key} 62`, `01 ${key} 64`]),
    },
    prepared: { wavGain: Object.fromEntries(keys.map((key) => [key, 0.77])) },
  };
});

/** The large chart with BGA planes that fade and frames bound to a key, and its timing. */
const largeBGAControlChart = oncePerFixtures(({ largeBmsJSON }) => {
  const chart = {
    ...largeBmsJSON,
    bms: {
      ...largeBmsJSON.bms,
      argb: { '01': '128,40,175,48' },
      swBGA: { '61': '100:400:16:0:255,255,255,255 00010203' },
    },
    events: largeBmsJSON.events.concat(
      Array.from({ length: 32 }, (_, index) => ({
        measure: index * 3,
        position: [0, 1] as const,
        ...[
          { channel: 'A2', value: '01' },
          { channel: '0C', value: '80' },
          { channel: 'A5', value: '61' },
        ][index % 3]!,
      })),
    ),
  };
  return { chart, timing: chartAPI.createTimingResolver(chart) };
});

const largeBmsonTiming = oncePerFixtures(({ largeBmsonJSON }) => chartAPI.createTimingResolver(largeBmsonJSON));

const BENCH_RANDOM_DRAWS_CACHE = new WeakMap<object, chartAPI.RandomDraws>();

function benchRandomDraws(source: chartAPI.ControlFlowSource): chartAPI.RandomDraws {
  let draws = BENCH_RANDOM_DRAWS_CACHE.get(source);
  if (draws === undefined) {
    draws = chartAPI.drawRandomOutcomes(source, () => 0.25);
    BENCH_RANDOM_DRAWS_CACHE.set(source, draws);
  }
  return draws;
}

const BENCH_COLOR_KEY_PIXELS = Uint8Array.from({ length: 256 * 256 * 4 }, (_, index) =>
  (index & 3) === 3 ? 255 : ((index >>> 2) & 1) === 1 ? 127 : 32,
);
const BENCH_LANE = Array.from({ length: 512 }, (_, at): chartAPI.LaneSpot => ({
  at,
  role: (['note', 'lnobj', 'in-turn', 'in-turn'] as const)[at % 4]!,
}));
const BENCH_COLOR_KEY_CHART = createEmptyJSON('bms');
const BENCH_BMD_CHART = createEmptyJSON('bms');
BENCH_BMD_CHART.metadata.bpm = 120;
BENCH_BMD_CHART.bms.bmd = true;
BENCH_BMD_CHART.resources.wav = { '01': 'P0 N60 V100 G48', '02': 'D N38 V100' };
BENCH_BMD_CHART.events = Array.from({ length: 2000 }, (_, index) => ({
  measure: index >> 4,
  channel: index % 2 === 0 ? '11' : '01',
  position: [index & 15, 16] as const,
  value: index % 2 === 0 ? '01' : '02',
}));
const BENCH_MIDI_CHART = createEmptyJSON('bms');
BENCH_MIDI_CHART.bms.midiFile = 'song.mid';
BENCH_MIDI_CHART.bms.soundFont = 'own.sf2';
const BENCH_VIDEO_CHART = createEmptyJSON('bms');
Object.assign(BENCH_VIDEO_CHART.bms, { videoFile: 'song.avi', videoFPS: 30, videoDelay: 15, videoColors: 16 });
const BENCH_VIDEO_FILE = { command: 'VIDEOFILE', path: 'song.avi', framesPerSecond: 30, startFrame: 15 } as const;
const BENCH_VIDEO_PIXELS = Uint8ClampedArray.from({ length: 256 * 256 * 4 }, (_, index) => (index * 7) & 255);

let BENCH_BMD_RESOLVED: chartAPI.ResolvedChart | undefined;
let BENCH_SOUND_RESOLVED: chartAPI.ResolvedChart | undefined;
const BENCH_TEXT_CHART = createEmptyJSON('bms');
BENCH_TEXT_CHART.resources.text = { '00': '"MISS"', '01': '"Hello"', '02': '""' };
BENCH_TEXT_CHART.events = [
  { measure: 0, channel: '99', position: [0, 1], value: '01' },
  { measure: 1, channel: '99', position: [0, 1], value: '02' },
];
BENCH_TEXT_CHART.bms.options = ['774:HI-SPEED_x0.77', 'charatbeatHDX:BGAMODE 0'];
BENCH_TEXT_CHART.bms.changeOption['01'] = '774:HIDDEN_STEALTH';
BENCH_TEXT_CHART.bms.changeOption['02'] = '774:HI-SPEED_x100.00';
BENCH_TEXT_CHART.events.push({ measure: 1, channel: 'A6', position: [0, 1], value: '02' });
BENCH_TEXT_CHART.events.push({ measure: 1, channel: 'A6', position: [0, 1], value: '01' });
const BENCH_CHART_OPTIONS = chartAPI.compileChartOptions(chartAPI.buildChartOptionTimeline(BENCH_TEXT_CHART));
const BENCH_HDX_CHART = createEmptyJSON('bms');
BENCH_HDX_CHART.bms.options = ['774:HI-SPEED_x0.77', 'charatbeatHDX:LONGMODE 1'];
const BENCH_TEXT_TIMELINE = chartAPI.buildChartTextTimeline(BENCH_TEXT_CHART);
BENCH_COLOR_KEY_CHART.bms.exBMP['01'] = '0,127,127,127 image.png';

const BENCH_FINGERPRINT_OPTIONS: chartAPI.BeMusicFingerprintOptions = { chartPath: 'sample.bms' };
const BENCH_FINGERPRINT_DOCUMENTS = new WeakMap<object, chartAPI.BeMusicFingerprintDocument>();

/** The play document of the bench chart's content outside control flow, to look for among its chart document's outcomes. */
function getBenchPlayDocument(
  json: Parameters<typeof chartAPI.createPlayFingerprintDocument>[0],
): chartAPI.BeMusicPlayFingerprintDocument {
  let document = BENCH_PLAY_DOCUMENTS.get(json);
  if (!document) {
    document = chartAPI.createPlayFingerprintDocument(json, BENCH_FINGERPRINT_OPTIONS);
    BENCH_PLAY_DOCUMENTS.set(json, document);
  }
  return document;
}
const BENCH_PLAY_DOCUMENTS = new WeakMap<object, chartAPI.BeMusicPlayFingerprintDocument>();

function getBenchFingerprintDocument(
  json: Parameters<typeof chartAPI.createChartFingerprintDocument>[0],
): chartAPI.BeMusicFingerprintDocument {
  let document = BENCH_FINGERPRINT_DOCUMENTS.get(json);
  if (!document) {
    document = chartAPI.createChartFingerprintDocument(json, BENCH_FINGERPRINT_OPTIONS);
    BENCH_FINGERPRINT_DOCUMENTS.set(json, document);
  }
  return document;
}

const BENCH_LRX_BGA_CHART = createEmptyJSON('lrx');
BENCH_LRX_BGA_CHART.lrx = {
  bga: [
    { slot: 0, tick: 0, image: 0, key: '01', dst: [0, 0, 640, 360], color: [255, 255, 255, 255], accel: 2 },
    { slot: 0, tick: 480, endTick: 960, image: 3, key: '04', chain: true, dst: [640, 360, 640, 360] },
  ],
};
const lrxBGAChart = BENCH_LRX_BGA_CHART;
const lrxBGAProgram = chartAPI.resolveLRXBGAProgram(BENCH_LRX_BGA_CHART, (beat) => beat / 2)!;
const BENCH_LRX_END_CHART = createEmptyJSON('lrx');
BENCH_LRX_END_CHART.lrx = { endTick: 960 };
const lrxEndResolved = chartAPI.resolveChart(BENCH_LRX_END_CHART);
const BENCH_BMSON_BGA = createEmptyJSON('bmson');
BENCH_BMSON_BGA.bmson.bga = {
  header: [
    { id: 10, name: 'a.png' },
    { id: 20, name: 'b.png' },
  ],
  events: [],
  poorEvents: [{ y: 0, id: 1 }],
  layerEvents: [{ y: 240, id: 1, idSet: [1, 20], condition: 'play', interval: 2 }],
  sequences: [{ id: 1, sequence: [{ time: 0, id: 0 }, { time: 100, id: 1 }, { time: 500 }] }],
};
const BENCH_BMSON_BGA_TIMING = chartAPI.createTimingResolver(BENCH_BMSON_BGA);
const BENCH_BMSON_BGA_SEQUENCE = chartAPI.buildBmsonBGAEventTimeline(BENCH_BMSON_BGA, BENCH_BMSON_BGA_TIMING)[0]!
  .sequences[0]!;

export function registerChartExportsCases(define: DefineBenchmarkCase): void {
  define('chart-model.readLR2ObjectKind', {
    run: () => {
      for (const channel of ['01', '11', '17', '59', 'D7', 'SC']) chartAPI.readLR2ObjectKind(channel, false);
    },
  });
  define('chart-model.listWAVDeclarations', {
    run: (fixtures) => {
      chartAPI.listWAVDeclarations(reversedWAVChart(fixtures));
    },
  });
  define('chart-model.keepWAVDeclarations', {
    run: (fixtures) => {
      const chart = reversedWAVChart(fixtures);
      chartAPI.keepWAVDeclarations(chart, chartAPI.listWAVDeclarations(chart));
    },
  });
  define('chart-model.mergeBranchWAVDeclarations', {
    run: (fixtures) => {
      chartAPI.mergeBranchWAVDeclarations(reversedWAVChart(fixtures), BENCH_BRANCH_WAV_LINES);
    },
  });
  define('chart-model.wavNameBytePrefixOfText', {
    run: () => {
      chartAPI.wavNameBytePrefixOfText('kick_01.wav');
      chartAPI.wavNameBytePrefixOfText('あ.wav');
    },
  });
  define('chart-model.compileChartOptions', {
    run: () => {
      chartAPI.compileChartOptions(chartAPI.buildChartOptionTimeline(BENCH_TEXT_CHART));
    },
  });
  define('chart-model.resolveChartOptionsAt', {
    run: () => {
      chartAPI.resolveChartOptionsAt(BENCH_CHART_OPTIONS.program, 1_000_000);
    },
  });
  define('chart-model.compileChartPlayOptions', {
    run: () => {
      chartAPI.compileChartPlayOptions({
        initial: ['774:RANDOM_ALL+', '774:CRAZY_GREAT2BAD', '774:CRAZY_ADDMINE', '774:NOTES_DBLCOPY'],
      });
    },
  });
  define('chart-model.parseChartPlayOption', {
    run: () => {
      chartAPI.parseChartPlayOption('774:CRAZY_HELLJUDGE');
    },
  });
  define('chart-model.isChartPlayOptionDeclaration', {
    run: () => {
      chartAPI.isChartPlayOptionDeclaration('774:RANDOM_MIRROR');
    },
  });
  define('chart-model.withPlayerChartPlayOptions', {
    run: () => {
      chartAPI.withPlayerChartPlayOptions({ version: 0, options: { random: 'RANDOM' } }, { hellJudge: true });
    },
  });
  define('chart-model.playerChartPlayOptionsOf', {
    run: () => {
      chartAPI.playerChartPlayOptionsOf({ judge: 'GREAT2BAD' }, { judge: 'GREAT2BAD', notes: 'COPY' });
    },
  });
  define('chart-model.hasChartPlayOptions', {
    run: () => {
      chartAPI.hasChartPlayOptions({ version: 0, options: { random: 'RANDOM' } });
    },
  });
  const visualInput = { progress: 0.5, channel: '11', beat: 12.5, seconds: 3.25, combo: 120 };
  const visualState = { hidden: 'HID-SUD', changeHS: 'CHAOS', crazySize: 'RD-SIZE', crazyWave: 'XWAVE2' } as const;
  define('chart-model.parseChartVisualOption', {
    run: () => {
      chartAPI.parseChartVisualOption('774:CHANGE-HS_LINEACCEL');
    },
  });
  define('chart-model.isChartVisualOptionValue', {
    run: () => {
      chartAPI.isChartVisualOptionValue('hidden', 'STEALTH');
    },
  });
  define('chart-model.hasChartVisualOptions', {
    run: () => {
      chartAPI.hasChartVisualOptions(visualState);
    },
  });
  define('chart-model.chartVisualHash01', {
    run: () => {
      chartAPI.chartVisualHash01(17, 12_500_000, 3);
    },
  });
  define('chart-model.resolveChartChangeHSProgress', {
    run: () => {
      chartAPI.resolveChartChangeHSProgress('CHAOS', visualInput);
    },
  });
  define('chart-model.resolveChartHiddenAlpha', {
    run: () => {
      chartAPI.resolveChartHiddenAlpha('BLINK', 0.5, 3.25);
    },
  });
  define('chart-model.resolveChartCrazyScale', {
    run: () => {
      chartAPI.resolveChartCrazyScale('RD-SIZE', visualInput);
    },
  });
  define('chart-model.resolveChartCrazyXOffset', {
    run: () => {
      chartAPI.resolveChartCrazyXOffset('XWAVE2', 0.5);
    },
  });
  define('chart-model.resolveChartNoteVisual', {
    run: () => {
      chartAPI.resolveChartNoteVisual(visualState, visualInput);
    },
  });
  const crazyNote = { channel: '11', beat: 12.5, seconds: 3.25 };
  const playfieldState = { hidden: 'M-SUDDEN', crazyLine: 'LINEMOVE2', crazyDark: 'DARK2' } as const;
  define('chart-model.resolveChartCrazyYProgress', {
    run: () => {
      chartAPI.resolveChartCrazyYProgress('YWAVE2', 0.5);
    },
  });
  define('chart-model.resolveChartCrazyWaveScale', {
    run: () => {
      chartAPI.resolveChartCrazyWaveScale('3DWAVE2', 0.5);
    },
  });
  define('chart-model.resolveChartCrazyTint', {
    run: () => {
      chartAPI.resolveChartCrazyTint('STAR', crazyNote);
    },
  });
  define('chart-model.resolveChartCrazyRotation', {
    run: () => {
      chartAPI.resolveChartCrazyRotation('SPIN', crazyNote);
    },
  });
  define('chart-model.resolveChartCrazyClones', {
    run: () => {
      chartAPI.resolveChartCrazyClones('S-CLONE', 0.5);
    },
  });
  define('chart-model.resolveChartLineLift', {
    run: () => {
      chartAPI.resolveChartLineLift('LINEMOVE2', 3.25);
    },
  });
  define('chart-model.resolveChartPlayfieldVisual', {
    run: () => {
      chartAPI.resolveChartPlayfieldVisual(playfieldState, 3.25);
    },
  });
  define('chart-model.hasChartPlayfieldVisual', {
    run: () => {
      chartAPI.hasChartPlayfieldVisual(playfieldState);
    },
  });
  define('chart-model.resolveChartLegacyOptionAlias', {
    run: () => {
      chartAPI.resolveChartLegacyOptionAlias('774:CRA-3DWAVE2');
    },
  });
  define('chart-model.compileChartGaugeOptions', {
    run: () => {
      chartAPI.compileChartGaugeOptions({ initial: ['774:GAMELEVEL_HYPER', '774:EXTRA_VERYHARD'] });
    },
  });
  define('chart-model.parseChartGaugeOption', {
    run: () => {
      chartAPI.parseChartGaugeOption('774:EXTRA_EASY');
    },
  });
  define('chart-model.isChartGaugeOptionDeclaration', {
    run: () => {
      chartAPI.isChartGaugeOptionDeclaration('774:GAMELEVEL_DANGER');
    },
  });
  define('chart-model.buildChartOptionTimeline', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.buildChartOptionTimeline(fixtures.largeBmsJSON);
    },
  });
  define('chart-model.buildChartTextTimeline', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.buildChartTextTimeline(fixtures.largeBmsJSON);
    },
  });
  define('chart-model.pickChartText', {
    run: () => {
      chartAPI.pickChartText(BENCH_TEXT_TIMELINE, 1);
    },
  });
  define('chart-model.buildBmsonBGAEventTimeline', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.buildBmsonBGAEventTimeline(fixtures.largeBmsonJSON, largeBmsonTiming(fixtures), {
        includeOrdinaryLayerClears: true,
      });
      // The large chart has no sequences.
      chartAPI.buildBmsonBGAEventTimeline(BENCH_BMSON_BGA, BENCH_BMSON_BGA_TIMING);
    },
  });
  define('chart-model.pickBmsonBGASequenceFrame', {
    run: () => {
      chartAPI.pickBmsonBGASequenceFrame(BENCH_BMSON_BGA_SEQUENCE, 0.2);
    },
  });
  define('chart-model.parseBMSKeyBoundBGA', {
    run: () => {
      chartAPI.parseBMSKeyBoundBGA('100:400:16:0:255,255,255,255 00010203');
    },
  });
  define('chart-model.pickKeyBoundBGAFrame', {
    run: () => {
      chartAPI.pickKeyBoundBGAFrame(
        {
          frameIntervalMs: 100,
          durationMs: 400,
          channel: '16',
          loop: false,
          argb: { a: 255, r: 255, g: 255, b: 255 },
          frames: ['00', '01', '02', '03'],
        },
        250,
      );
    },
  });
  define('chart-model.buildKeyBoundBGATimeline', {
    revision: 2,
    run: (fixtures) => {
      const { chart, timing } = largeBGAControlChart(fixtures);
      chartAPI.buildKeyBoundBGATimeline(chart, timing);
    },
  });
  define('chart-model.resolveBMSExBMPColorKey', {
    run: () => {
      chartAPI.resolveBMSExBMPColorKey(BENCH_COLOR_KEY_CHART, '01');
    },
  });
  define('chart-model.applyBMSColorKey', {
    run: () => {
      chartAPI.applyBMSColorKey(BENCH_COLOR_KEY_PIXELS, { a: 0, r: 127, g: 127, b: 127 }, false);
    },
  });
  define('chart-model.buildBGAOpacityTimelines', {
    revision: 2,
    run: (fixtures) => {
      const { chart, timing } = largeBGAControlChart(fixtures);
      chartAPI.buildBGAOpacityTimelines(chart, timing);
    },
  });
  define('chart-model.pickBGATint', {
    run: () => {
      chartAPI.pickBGATint(
        [
          { seconds: 0, opacity: 1, tint: 0x28af30 },
          { seconds: 1, opacity: 0.5, tint: 0xead2ad },
        ],
        1.5,
      );
    },
  });
  define('chart-model.pickBGAOpacity', {
    run: () => {
      chartAPI.pickBGAOpacity(
        [
          { seconds: 0, opacity: 1 },
          { seconds: 1, opacity: 128 / 255 },
        ],
        1.5,
      );
    },
  });
  define('chart-model.keysOutBGALayerBlack', {
    run: (fixtures) => {
      chartAPI.keysOutBGALayerBlack(fixtures.sampleBmsJSON, '01');
    },
  });
  define('chart-model.resolvePoorBGAMode', {
    run: () => {
      chartAPI.resolvePoorBGAMode('1');
    },
  });
  define('chart-model.parseBPMFrom03Token', {
    run: () => {
      chartAPI.parseBPMFrom03Token('7F');
    },
  });
  define('chart-model.getMeasureBeats', {
    run: () => {
      chartAPI.getMeasureBeats(1.5);
    },
  });
  define('chart-model.measureToBeat', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.measureToBeat(fixtures.largeBmsJSON, 90, 0.5);
    },
  });
  define('chart-model.eventToBeat', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.eventToBeat(fixtures.largeBmsJSON, fixtures.largeBmsJSON.events.at(-1)!);
    },
  });
  define('chart-model.createBeatResolver', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.createBeatResolver(fixtures.largeBmsJSON);
    },
  });
  define('chart-model.sortEvents', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.sortEvents(fixtures.largeBmsJSON.events);
    },
  });
  define('chart-model.sortEventsInPlace', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.sortEventsInPlace([...eventsInFileOrder(fixtures)]);
    },
  });
  define('chart-model.compareEvents', {
    run: (fixtures) => {
      chartAPI.compareEvents(fixtures.eventA, fixtures.eventB);
    },
  });
  define('chart-model.isPMSChartPath', {
    run: () => {
      chartAPI.isPMSChartPath('Songs/Bench/main.pms');
      chartAPI.isPMSChartPath('music/bench/01_bench_n.n2s');
      chartAPI.isPMSChartPath('Songs/Bench.pms/main.bme');
    },
  });
  define('chart-model.resolveChartPlayVariant', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.resolveChartPlayVariant({
        chartPath: 'sample.bme',
        events: fixtures.largeBmsJSON.events,
        bms: fixtures.largeBmsJSON.bms,
      });
    },
  });
  define('chart-model.getPlayModeLayouts', {
    run: () => {
      chartAPI.getPlayModeLayouts('9');
    },
  });
  define('chart-model.findPlayModeLane', {
    run: () => {
      chartAPI.findPlayModeLane('48', '2Q');
    },
  });
  define('chart-model.resolveLaneSide', {
    run: () => {
      chartAPI.resolveLaneSide('22', '9');
    },
  });
  define('chart-model.resolvePlayLaneChannels', {
    run: () => {
      chartAPI.resolvePlayLaneChannels('1A');
    },
  });
  define('chart-model.resolveGenericBmsonKeyCount', {
    run: () => {
      chartAPI.resolveGenericBmsonKeyCount('generic-70keys');
      chartAPI.resolveGenericBmsonKeyCount('beat-7k');
    },
  });
  define('chart-model.resolveBmsonModeHintLayout', {
    run: () => {
      chartAPI.resolveBmsonModeHintLayout(' beat-10k ');
      chartAPI.resolveBmsonModeHintLayout('generic-70keys');
    },
  });
  define('chart-model.resolveChartReferenceBPM', {
    run: (fixtures) => {
      chartAPI.resolveChartReferenceBPM(fixtures.sampleBmsJSON, 120);
    },
  });
  define('chart-model.resolveChartMainBPM', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.resolveChartMainBPM(resolvedLargeChart(fixtures));
    },
  });
  define('chart-model.parseBMSExWAV', {
    run: () => {
      chartAPI.parseBMSExWAV('pvf 1024,-200,48000 sample.wav');
    },
  });
  define('chart-model.exWAVVolumeMillibelsToLinearGain', {
    run: () => {
      chartAPI.exWAVVolumeMillibelsToLinearGain(-600);
    },
  });
  define('chart-model.collectBMSExWAVVolumeMultipliers', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.collectBMSExWAVVolumeMultipliers(largeWAVChart(fixtures).bms.exWAV);
    },
  });
  define('chart-model.parseBMSExBMP', {
    run: () => {
      chartAPI.parseBMSExBMP('255,0,0,0 backdrop.bmp');
    },
  });
  define('chart-model.parseBmsBGA', {
    run: () => {
      chartAPI.parseBmsBGA('02 0 0 256 256 0 0');
      chartAPI.parseBmsBGA('100 0 0 64 64 0 0', 62, true);
    },
  });
  define('chart-model.parseBmsARGB', {
    run: () => {
      chartAPI.parseBmsARGB('FF112233');
    },
  });
  define('chart-model.volWAVToLinearGain', {
    run: () => {
      chartAPI.volWAVToLinearGain(80);
    },
  });
  define('chart-model.wavCmdVolumePercentToLinearGain', {
    run: () => {
      chartAPI.wavCmdVolumePercentToLinearGain(64);
    },
  });
  define('chart-model.resolveBmsWAVResources', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.resolveBmsWAVResources(largeWAVChart(fixtures));
    },
  });
  define('chart-model.resolveReferencedBmsWAVResources', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.resolveReferencedBmsWAVResources(largeWAVChart(fixtures));
    },
  });
  define('chart-model.resolveBmsExWAVDeclarations', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.resolveBmsExWAVDeclarations(largeWAVChart(fixtures));
    },
  });
  define('chart-model.collectBmsWAVPlaybackModifiers', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.collectBmsWAVPlaybackModifiers(largeWAVChart(fixtures));
    },
  });
  define('chart-model.resolveBmsWAVPlayback', {
    run: () => {
      chartAPI.resolveBmsWAVPlayback({ semitones: 12, frequencyHz: 22050, pan: -600, durationSeconds: 0.1 }, 44100);
    },
  });
  define('chart-model.parseBmsWAVCmd', {
    run: () => {
      chartAPI.parseBmsWAVCmd('01 0A 64');
    },
  });
  define('chart-model.collectBmsWAVCmdVolumeMultipliers', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.collectBmsWAVCmdVolumeMultipliers(largeWAVChart(fixtures).bms.wavCmds);
    },
  });
  define('chart-model.collectBmsWAVVolumeMultipliers', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.collectBmsWAVVolumeMultipliers(largeWAVChart(fixtures));
    },
  });
  define('chart-model.isTempoChannel', {
    run: () => {
      chartAPI.isTempoChannel('08');
    },
  });
  define('chart-model.isStopChannel', {
    run: () => {
      chartAPI.isStopChannel('09');
    },
  });
  define('chart-model.isFileOrderChannel', {
    run: () => {
      chartAPI.isFileOrderChannel('08');
    },
  });
  define('chart-model.compareLineOrders', {
    run: () => {
      chartAPI.compareLineOrders({ bmsLineOrder: 2 }, { bmsLineOrder: 1 }, '11');
      chartAPI.compareLineOrders({}, { bmsLineOrder: 1 }, 'D1');
    },
  });
  define('chart-model.replacesMeasureLength', {
    run: () => {
      chartAPI.replacesMeasureLength({ bmsLineOrder: 2 }, { bmsLineOrder: 1 });
    },
  });
  define('chart-model.isScrollChannel', {
    run: () => {
      chartAPI.isScrollChannel('SC');
    },
  });
  define('chart-model.isLandmineChannel', {
    run: () => {
      chartAPI.isLandmineChannel('D1');
    },
  });
  define('chart-model.isSampleTriggerChannel', {
    run: () => {
      chartAPI.isSampleTriggerChannel('11');
    },
  });
  define('chart-model.isPlayableChannel', {
    run: () => {
      chartAPI.isPlayableChannel('11');
    },
  });
  define('chart-model.isPlayLaneSoundChannel', {
    run: () => {
      chartAPI.isPlayLaneSoundChannel('31');
    },
  });
  define('chart-model.resolveLRXBGAProgram', {
    run: () => {
      chartAPI.resolveLRXBGAProgram(lrxBGAChart, (beat) => beat / 2);
    },
  });
  define('chart-model.resolveLRXPlayEndSeconds', {
    run: () => {
      chartAPI.resolveLRXPlayEndSeconds(lrxEndResolved);
    },
  });
  define('chart-model.sampleLRXBGA', {
    run: () => {
      chartAPI.sampleLRXBGA(lrxBGAProgram, 0, 0.75, () => [256, 256]);
    },
  });
  define('chart-model.easeLRXBGA', {
    run: () => {
      chartAPI.easeLRXBGA(0, 100, 0, 1, 0.5, 2);
    },
  });
  define('chart-model.playsAtKeysoundVolume', {
    run: () => {
      chartAPI.playsAtKeysoundVolume('01', { lrx: { keyVolume: true } });
    },
  });
  define('chart-model.mapBMSLongNoteChannelToPlayable', {
    run: () => {
      chartAPI.mapBMSLongNoteChannelToPlayable('51');
    },
  });
  define('chart-model.isBMSLongNoteChannel', {
    run: () => {
      chartAPI.isBMSLongNoteChannel('61');
    },
  });
  define('chart-model.isBmsBGMVolumeChangeChannel', {
    run: () => {
      chartAPI.isBmsBGMVolumeChangeChannel('97');
    },
  });
  define('chart-model.isBMSKeyVolumeChangeChannel', {
    run: () => {
      chartAPI.isBMSKeyVolumeChangeChannel('98');
    },
  });
  define('chart-model.isBMSDynamicVolumeChangeChannel', {
    run: () => {
      chartAPI.isBMSDynamicVolumeChangeChannel('97');
    },
  });
  define('chart-model.parseBMSDynamicVolumeGain', {
    run: () => {
      chartAPI.parseBMSDynamicVolumeGain('80');
    },
  });
  define('chart-model.usesMonophonicWAVPlayback', {
    run: (fixtures) => {
      chartAPI.usesMonophonicWAVPlayback(fixtures.sampleBmsJSON);
    },
  });
  define('chart-model.resolveBMSLongNotes', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.resolveBMSLongNotes(fixtures.largeBmsJSON, { inferLNTypeWhenMissing: true });
    },
  });
  define('chart-model.collectLNOBJEndEvents', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.collectLNOBJEndEvents(fixtures.largeBmsJSON);
    },
  });
  define('chart-model.resolveLNOBJLongNotes', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.resolveLNOBJLongNotes(fixtures.largeBmsJSON);
    },
  });
  define('chart-model.createLaneRoleReader', {
    run: (fixtures) => {
      chartAPI.createLaneRoleReader(fixtures.sampleBmsJSON);
    },
  });
  define('chart-model.pairLaneObjects', {
    run: () => {
      chartAPI.pairLaneObjects(BENCH_LANE);
    },
  });
  define('chart-model.createChartFingerprintDocument', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.createChartFingerprintDocument(fixtures.largeControlFlowJSON, BENCH_FINGERPRINT_OPTIONS);
    },
  });
  define('chart-model.createPlayFingerprintDocument', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.createPlayFingerprintDocument(fixtures.largeBmsJSON, BENCH_FINGERPRINT_OPTIONS);
    },
  });
  define('chart-model.canonicalizeFingerprintDocument', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.canonicalizeFingerprintDocument(getBenchFingerprintDocument(fixtures.largeControlFlowJSON));
    },
  });
  define('chart-model.computeChartFingerprint', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.computeChartFingerprint(fixtures.largeControlFlowJSON, BENCH_FINGERPRINT_OPTIONS);
    },
  });
  define('chart-model.canonicalizeJSONValue', {
    run: () => {
      chartAPI.canonicalizeJSONValue({
        v: 'bmcourse0',
        kind: 'grade',
        constraints: ['gauge_lr2', 'grade_mirror'],
        stages: ['bmfp0:a', 'bmfp0:b', 'bmfp0:c', 'bmfp0:d'],
      });
    },
  });
  define('chart-model.sha256Hex', {
    run: () => {
      chartAPI.sha256Hex('bmcourse0 bench text: grade gauge_lr2 grade_mirror bmfp0:0123456789abcdef');
    },
  });
  define('chart-model.computeFingerprintOfDocument', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.computeFingerprintOfDocument(getBenchFingerprintDocument(fixtures.largeControlFlowJSON));
    },
  });
  define('chart-model.matchChartDocumentOutcome', {
    revision: 2,
    run: (fixtures) => {
      // The outcome played is the first one tried: trying all 256 of the large chart takes a quarter of a second.
      chartAPI.matchChartDocumentOutcome(
        getBenchFingerprintDocument(fixtures.largeControlFlowJSON),
        getBenchPlayDocument(fixtures.largeBmsJSON),
      );
    },
  });
  define('chart-model.computePlayFingerprint', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.computePlayFingerprint(fixtures.largeBmsJSON, BENCH_FINGERPRINT_OPTIONS);
    },
  });
  define('chart-model.drawRandomOutcomes', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.drawRandomOutcomes(fixtures.largeControlFlowJSON, () => 0.25);
    },
  });
  define('chart-model.hasConditionalBlock', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.hasConditionalBlock(fixtures.largeControlFlowJSON);
    },
  });
  define('chart-model.collectUndrawnControlFlow', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.collectUndrawnControlFlow(fixtures.largeControlFlowJSON);
    },
  });
  define('chart-model.collectConditionalBranches', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.collectConditionalBranches(
        fixtures.largeControlFlowJSON,
        benchRandomDraws(fixtures.largeControlFlowJSON),
      );
    },
  });
  const conditionalState = {
    SCORE: 1200,
    RATE: 80,
    COMBO: 50,
    MAXCOMBO: 300,
    PGREAT: 500,
    GREAT: 200,
    GOOD: 30,
    BAD: 5,
    POOR: 10,
    MISS: 15,
    GAUGE: 72,
    LAMP: 5,
    AUTO: 0,
  };
  const conditionalBlock = {
    measure: 65.5,
    branches: [{ when: 'MISS>=100' }, { when: 'GAUGE<30' }, { default: true as const }],
  };
  define('chart-model.parseConditionalCondition', {
    run: () => {
      chartAPI.parseConditionalCondition('MISS>=100');
    },
  });
  define('chart-model.evaluateConditionalCondition', {
    run: () => {
      chartAPI.evaluateConditionalCondition({ variable: 'GAUGE', operator: '<', value: 30 }, conditionalState);
    },
  });
  define('chart-model.selectConditionalBranch', {
    run: () => {
      chartAPI.selectConditionalBranch(conditionalBlock, conditionalState);
    },
  });
  define('chart-model.findConditionalDefaultBranch', {
    run: () => {
      chartAPI.findConditionalDefaultBranch(conditionalBlock);
    },
  });
  const conditionalTempoChanges = Array.from({ length: 64 }, (_, index) => ({
    measure: 64 + (index % 4),
    channel: '08',
    position: [index % 8, 8] as const,
    value: '01',
    prepared: { conditional: { block: 0, branch: index % 3 } },
  }));
  define('chart-model.settleConditionalTiming', {
    run: () => {
      chartAPI.settleConditionalTiming(conditionalTempoChanges, [conditionalBlock]);
    },
  });
  define('chart-model.evaluateControlFlow', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.evaluateControlFlow(fixtures.largeControlFlowJSON, benchRandomDraws(fixtures.largeControlFlowJSON));
    },
  });
  define('chart-model.hasControlFlow', {
    run: (fixtures) => {
      chartAPI.hasControlFlow(fixtures.controlFlowJSON);
    },
  });
  define('chart-model.createTimingResolver', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.createTimingResolver(fixtures.largeBmsJSON);
    },
  });
  define('chart-model.resolveExtendedBPM', {
    run: (fixtures) => {
      chartAPI.resolveExtendedBPM(fixtures.sampleBmsJSON, '01');
    },
  });
  define('chart-model.isReversingBPMEvent', {
    run: (fixtures) => {
      chartAPI.isReversingBPMEvent(fixtures.sampleBmsJSON, { channel: '08', value: '01' });
    },
  });
  define('chart-model.createTimingBuildContext', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.createTimingBuildContext(fixtures.largeBmsJSON);
    },
  });
  define('chart-model.createTimingResolverWithContext', {
    revision: 2,
    run: (fixtures) => {
      const context = chartAPI.createTimingBuildContext(fixtures.largeBmsJSON);
      chartAPI.createTimingResolverWithContext(fixtures.largeBmsJSON, context);
    },
  });
  define('chart-model.mirrorBeatAtTempoReversal', {
    run: () => {
      const reversal = { beat: 16, seconds: 7.5 };
      chartAPI.mirrorBeatAtTempoReversal(reversal, 5, 10);
      chartAPI.mirrorBeatAtTempoReversal(reversal, 9, 17.5);
      chartAPI.mirrorBeatAtTempoReversal(undefined, 9, 17.5);
    },
  });
  define('chart-model.firesBeforeTempoReversal', {
    run: () => {
      const reversal = { beat: 16, seconds: 7.5 };
      chartAPI.firesBeforeTempoReversal(reversal, 5, '01');
      chartAPI.firesBeforeTempoReversal(reversal, 7.5, '01');
      chartAPI.firesBeforeTempoReversal(reversal, 7.5, '11');
      chartAPI.firesBeforeTempoReversal(undefined, 9, '11');
    },
  });
  define('chart-model.collectSampleTriggers', {
    revision: 2,
    run: (fixtures) => {
      const resolver = chartAPI.createTimingResolver(fixtures.largeBmsJSON);
      chartAPI.collectSampleTriggers(fixtures.largeBmsJSON, resolver, { inferBmsLNTypeWhenMissing: true });
    },
  });
  define('chart-model.collectSampleTriggersWithContext', {
    revision: 2,
    run: (fixtures) => {
      const context = chartAPI.createTimingBuildContext(fixtures.largeBmsJSON);
      const resolver = chartAPI.createTimingResolverWithContext(fixtures.largeBmsJSON, context);
      chartAPI.collectSampleTriggersWithContext(fixtures.largeBmsJSON, resolver, context, {
        inferBmsLNTypeWhenMissing: true,
      });
    },
  });
  define('chart-model.createBmsonSamplePlaybackMap', {
    revision: 2,
    run: (fixtures) => {
      const context = chartAPI.createTimingBuildContext(fixtures.largeBmsonJSON);
      const resolver = chartAPI.createTimingResolverWithContext(fixtures.largeBmsonJSON, context);
      chartAPI.createBmsonSamplePlaybackMap(
        fixtures.largeBmsonJSON,
        resolver,
        fixtures.largeBmsonJSON.events,
        context.beatResolver,
      );
    },
  });
  define('chart-model.createMeasureTimeline', {
    revision: 2,
    run: (fixtures) => {
      const json = fixtures.largeBmsJSON;
      chartAPI.createMeasureTimeline(json, chartAPI.createTimingResolver(json), chartAPI.createBeatResolver(json));
    },
  });
  define('chart-model.createBPMTimeline', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.createBPMTimeline(fixtures.largeBmsJSON, chartAPI.createTimingResolver(fixtures.largeBmsJSON));
    },
  });
  define('chart-model.createScrollTimeline', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.createScrollTimeline(fixtures.largeBmsJSON, chartAPI.createBeatResolver(fixtures.largeBmsJSON));
    },
  });
  define('chart-model.createSpeedTimeline', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.createSpeedTimeline(fixtures.largeBmsJSON, chartAPI.createBeatResolver(fixtures.largeBmsJSON));
    },
  });
  define('chart-model.createStopBeatWindows', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.createStopBeatWindows(chartAPI.createTimingResolver(fixtures.largeBmsJSON));
    },
  });
  define('chart-model.createBeatAtSecondsResolver', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.createBeatAtSecondsResolver(fixtures.largeBmsJSON)(150);
    },
  });
  define('chart-model.createBeatAtSecondsResolverFromTimingResolver', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.createBeatAtSecondsResolverFromTimingResolver(chartAPI.createTimingResolver(fixtures.largeBmsJSON))(150);
    },
  });
  define('chart-model.countBmsonBarLines', {
    run: (fixtures) => {
      chartAPI.countBmsonBarLines(fixtures.largeBmsJSON);
    },
  });
  define('chart-model.createBmsonLinePulses', {
    run: (fixtures) => {
      const { bmson, measures } = fixtures.largeBmsJSON;
      chartAPI.createBmsonLinePulses({ bmson: { ...bmson, barLines: 1000 }, measures }, 240);
    },
  });
  define('chart-model.createMeasureBoundariesBeats', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.createMeasureBoundariesBeats(fixtures.largeBmsJSON, chartAPI.createBeatResolver(fixtures.largeBmsJSON));
    },
  });
  define('chart-model.buildBGATimelines', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.buildBGATimelines(fixtures.largeBmsJSON, chartAPI.createTimingResolver(fixtures.largeBmsJSON));
    },
  });
  define('chart-model.buildBmsBGATimeline', {
    revision: 2,
    run: (fixtures) => {
      const json = fixtures.largeBmsJSON;
      chartAPI.buildBmsBGATimeline(json.events, chartAPI.createTimingResolver(json), '04');
    },
  });
  define('chart-model.resolveChartLongNoteMode', {
    run: (fixtures) => {
      chartAPI.resolveChartLongNoteMode(fixtures.sampleBmsJSON);
      chartAPI.resolveChartLongNoteMode(BENCH_HDX_CHART);
    },
  });
  define('chart-model.resolveChartTotal', {
    run: (fixtures) => {
      chartAPI.resolveChartTotal(fixtures.sampleBmsJSON);
      chartAPI.resolveChartTotal(fixtures.sampleBmsonJSON);
    },
  });
  define('chart-model.resolvePotionRecovery', {
    run: () => {
      chartAPI.resolvePotionRecovery({ value: '0A' });
    },
  });
  define('chart-model.parseOptionWordDeclaration', {
    run: () => {
      chartAPI.parseOptionWordDeclaration('CONSTANT, forecast STRICTMINE');
      chartAPI.parseOptionWordDeclaration('774:RANDOM_MIRROR');
    },
  });
  define('chart-model.resolveOptionWordFlags', {
    run: (fixtures) => {
      chartAPI.resolveOptionWordFlags(fixtures.sampleBmsJSON);
    },
  });
  define('chart-model.resolveBMSSubartist', {
    run: (fixtures) => {
      chartAPI.resolveBMSSubartist(fixtures.sampleBmsJSON);
    },
  });
  define('chart-model.classifyExtensionChannel', {
    run: () => {
      chartAPI.classifyExtensionChannel('F1');
      chartAPI.classifyExtensionChannel('SG');
      chartAPI.classifyExtensionChannel('11');
    },
  });
  define('chart-model.isExtensionChannel', {
    run: () => {
      chartAPI.isExtensionChannel('ST');
    },
  });
  const overflowEvidence = {
    imagePaths: ['a.bmp', 'b.bmp'],
    imageSizes: [
      { width: 256, height: 256 },
      { width: 512, height: 384 },
    ],
    oldestFileTime: Date.UTC(2008, 5, 1),
  };
  define('chart-model.readBGAOverflowDeclaration', {
    run: () => {
      chartAPI.readBGAOverflowDeclaration({ bms: { bgaOverflow: 'Y' }, bmson: undefined } as never);
    },
  });
  define('chart-model.detectBGAOverflow', {
    run: () => {
      chartAPI.detectBGAOverflow(overflowEvidence);
    },
  });
  define('chart-model.resolveBGAOverflow', {
    run: () => {
      chartAPI.resolveBGAOverflow({ bms: {}, bmson: undefined } as never, overflowEvidence);
    },
  });
  define('chart-model.resolveLandmineDamageBase', {
    run: () => {
      chartAPI.resolveLandmineDamageBase({ bms: { bmd: true } });
    },
  });
  define('chart-model.resolveChartMIDIFile', {
    run: () => {
      chartAPI.resolveChartMIDIFile(BENCH_MIDI_CHART);
    },
  });
  define('chart-model.midiFileSampleKey', {
    run: () => {
      chartAPI.midiFileSampleKey(3);
    },
  });
  define('chart-model.createMIDIFileEvent', {
    run: () => {
      chartAPI.createMIDIFileEvent(3);
    },
  });
  define('chart-model.resolveChartVideoFile', {
    run: () => {
      chartAPI.resolveChartVideoFile(BENCH_VIDEO_CHART);
    },
  });
  define('chart-model.chartVideoFileKey', {
    run: () => {
      chartAPI.chartVideoFileKey(3);
    },
  });
  define('chart-model.needsVideoFrameRate', {
    run: () => {
      chartAPI.needsVideoFrameRate(BENCH_VIDEO_FILE);
    },
  });
  define('chart-model.resolveVideoFilePlayback', {
    run: () => {
      chartAPI.resolveVideoFilePlayback(BENCH_VIDEO_FILE, 29.97, 1.1);
    },
  });
  define('chart-model.resolveVideoFilePosition', {
    run: () => {
      chartAPI.resolveVideoFilePosition({ command: 'VIDEOFILE', rate: 2, startSeconds: 0.5 }, 95.25, 30);
    },
  });
  define('chart-model.resolveVideoColorDepth', {
    run: () => {
      chartAPI.resolveVideoColorDepth(16);
    },
  });
  define('chart-model.reduceVideoColors', {
    run: () => {
      chartAPI.reduceVideoColors(BENCH_VIDEO_PIXELS, [5, 6, 5]);
    },
  });
  define('chart-model.parseBMDSoundDefinition', {
    run: () => {
      chartAPI.parseBMDSoundDefinition('P0 N60 V100 G48');
    },
  });
  define('chart-model.isBMDSoundTempoDependent', {
    run: () => {
      chartAPI.isBMDSoundTempoDependent({ drum: false, bank: 0, program: 0, note: 60, gate: 48 });
    },
  });
  define('chart-model.bmdGateMilliseconds', {
    run: () => {
      chartAPI.bmdGateMilliseconds((BENCH_BMD_RESOLVED ??= chartAPI.resolveChart(BENCH_BMD_CHART)).timing, 4, 48);
    },
  });
  define('chart-model.bmdVoiceKey', {
    run: () => {
      chartAPI.bmdVoiceKey('01', 500);
    },
  });
  define('chart-model.planBMDSynthesis', {
    revision: 2,
    run: () => {
      chartAPI.planBMDSynthesis((BENCH_BMD_RESOLVED ??= chartAPI.resolveChart(BENCH_BMD_CHART)));
    },
  });
  define('chart-model.listAutoPlaySounds', {
    run: (fixtures) => {
      chartAPI.listAutoPlaySounds((BENCH_SOUND_RESOLVED ??= chartAPI.resolveChart(fixtures.largeBmsJSON)));
    },
  });
  define('chart-model.listPlayedVolumeChanges', {
    run: (fixtures) => {
      chartAPI.listPlayedVolumeChanges((BENCH_SOUND_RESOLVED ??= chartAPI.resolveChart(fixtures.largeBmsJSON)));
    },
  });
  define('chart-model.createSoundVoiceResolver', {
    run: () => {
      chartAPI.createSoundVoiceResolver((BENCH_BMD_RESOLVED ??= chartAPI.resolveChart(BENCH_BMD_CHART)));
    },
  });
  define('chart-model.isLongNoteMode', {
    run: () => {
      chartAPI.isLongNoteMode(4);
    },
  });
  define('chart-model.resolveLandmineDamage', {
    run: () => {
      chartAPI.resolveLandmineDamage({ value: '0A' }, 36, 'bms');
    },
  });
  define('chart-model.resolveChart', {
    revision: 2,
    run: (fixtures) => {
      const resolved = chartAPI.resolveChart(fixtures.largeBmsJSON, { chartPath: 'sample.bms' });
      // Reads the lazily built lists, which are what the case measures.
      /* eslint-disable no-unused-expressions */
      resolved.notes;
      resolved.mines;
      resolved.invisibleNotes;
      resolved.sampleTriggers;
      /* eslint-enable no-unused-expressions */
    },
  });
  define('chart-model.readConditionalReversalPaths', {
    run: () => {
      chartAPI.readConditionalReversalPaths([
        { blocks: [{ branch: 0, defaultBranch: 1, timeUs: 100 }], reversalTimeUs: 200 },
      ]);
    },
  });
  define('chart-model.conditionalReversalPaths', {
    run: (fixtures) => {
      chartAPI.conditionalReversalPaths(fixtures.controlFlowJSON);
    },
  });
  define('chart-model.detectFootPedal', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.detectFootPedal(fixtures.largeBmsJSON, '7', 'song.bms');
    },
  });
  define('chart-model.hasFootPedalPath', {
    run: () => {
      chartAPI.hasFootPedalPath('songs/FP/song.bms');
    },
  });
  define('chart-model.countScoredNotes', {
    revision: 2,
    run: (fixtures) => {
      chartAPI.countScoredNotes(fixtures.largeBmsJSON, { chartPath: 'sample.bms', inferBmsLNTypeWhenMissing: true });
    },
  });
  define('chart-model.isInvisibleNoteChannel', {
    run: () => {
      chartAPI.isInvisibleNoteChannel('3A');
    },
  });
  define('chart-model.isFreeZoneChannel', {
    run: () => {
      chartAPI.isFreeZoneChannel('17', '7');
    },
  });
  const mineCovers = Array.from({ length: 256 }, (_, index) => ({
    lane: `1${(index % 7) + 1}`,
    from: index * 4,
    to: index % 3 === 0 ? index * 4 + 12 : index * 4,
  }));
  define('chart-model.createMineCoverTest', {
    run: () => {
      const isCovered = chartAPI.createMineCoverTest(mineCovers, (left, right) => left - right);
      for (let at = 0; at < 1024; at += 4) isCovered('11', at);
    },
  });
  define('chart-model.isCountedNote', {
    run: () => {
      chartAPI.isCountedNote({ zoneInner: true });
    },
  });
  define('chart-model.countBeatorajaNote', {
    run: () => {
      chartAPI.countBeatorajaNote({ kind: 'ln', lnMode: 2 });
    },
  });
  define('chart-model.isHeldLongNote', {
    run: () => {
      chartAPI.isHeldLongNote({ kind: 'ln', endBeat: 4, freeZone: true });
    },
  });
  const assetFiles = new Map(
    ['songs/a/kick.ogg', 'songs/a/bga.mp4', 'songs/a/back.png'].map((path) => [path.toLowerCase(), path]),
  );
  const assetLookup = (candidate: string) => assetFiles.get(candidate.toLowerCase());
  define('chart-model.chartAssetLookupFolders', {
    run: () => {
      chartAPI.chartAssetLookupFolders('songs/a/extra/7key.bms');
    },
  });
  define('chart-model.chartAssetCandidatesInFolder', {
    run: () => {
      chartAPI.chartAssetCandidatesInFolder('songs/a/7key.bms', 'wav/kick.wav');
    },
  });
  define('chart-model.chartAudioFallbackPaths', {
    run: () => {
      chartAPI.chartAudioFallbackPaths('kick.wav');
    },
  });
  define('chart-model.chartAudioPathsInFolder', {
    run: () => {
      chartAPI.chartAudioPathsInFolder('kick.wav', 'wav/');
    },
  });
  define('chart-model.joinChartPathWAVPrefix', {
    run: () => {
      chartAPI.joinChartPathWAVPrefix('wav/', 'kick.wav');
    },
  });
  define('chart-model.chartImageFallbackPaths', {
    run: () => {
      chartAPI.chartImageFallbackPaths('bga.mpg');
    },
  });
  define('chart-model.chartStillImageFallbackPaths', {
    run: () => {
      chartAPI.chartStillImageFallbackPaths('back');
    },
  });
  define('chart-model.isChartVideoPath', {
    run: () => {
      chartAPI.isChartVideoPath('bga.wmv');
    },
  });
  define('chart-model.resolveChartAssetKey', {
    run: () => {
      chartAPI.resolveChartAssetKey('songs/a/extra/7key.bms', 'back.png', assetLookup);
    },
  });
  define('chart-model.resolveChartAudioKey', {
    run: () => {
      chartAPI.resolveChartAudioKey('songs/a/extra/7key.bms', 'kick.wav', assetLookup);
    },
  });
  define('chart-model.resolveChartBGAKey', {
    run: () => {
      chartAPI.resolveChartBGAKey('songs/a/7key.bms', 'bga.mpg', assetLookup);
    },
  });
  define('chart-model.openChartFolder', {
    ioBound: true,
    run: async (fixtures) => {
      await chartAPI.openChartFolder(fixtures.tmpDir).findSound('missing.wav');
    },
  });
}
