import * as chartAPI from '@be-music/chart-model';
import { createEmptyJSON } from '@be-music/chart-source';
import type { DefineBenchmarkCase } from '../../../scripts/bench/exports.types.ts';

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
const BENCH_EXWAV_CHART = createEmptyJSON('bms');
const BENCH_BMD_CHART = createEmptyJSON('bms');
BENCH_BMD_CHART.metadata.bpm = 120;
BENCH_BMD_CHART.bms.bmd = true;
BENCH_BMD_CHART.resources.wav = { '01': 'P0 N60 V100 G48', '02': 'D N38 V100' };
BENCH_BMD_CHART.events = Array.from({ length: 64 }, (_, index) => ({
  measure: index >> 2,
  channel: index % 2 === 0 ? '11' : '01',
  position: [index & 3, 4] as const,
  value: index % 2 === 0 ? '01' : '02',
}));
const BENCH_MIDI_CHART = createEmptyJSON('bms');
BENCH_MIDI_CHART.bms.midiFile = 'song.mid';
BENCH_MIDI_CHART.bms.soundFont = 'own.sf2';

let BENCH_BMD_RESOLVED: chartAPI.ResolvedChart | undefined;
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
BENCH_EXWAV_CHART.resources.wav = { '01': 'ordinary.wav' };
BENCH_EXWAV_CHART.bms.exWAV = { '01': 'pvf 500 -600 48000 extended.wav', '02': 'v 0 only.wav' };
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
      chartAPI.withPlayerChartPlayOptions({ version: 1, options: { random: 'RANDOM' } }, { hellJudge: true });
    },
  });
  define('chart-model.playerChartPlayOptionsOf', {
    run: () => {
      chartAPI.playerChartPlayOptionsOf({ judge: 'GREAT2BAD' }, { judge: 'GREAT2BAD', notes: 'COPY' });
    },
  });
  define('chart-model.isLegacyChartPlayOptionProgram', {
    run: () => {
      chartAPI.isLegacyChartPlayOptionProgram({ version: 1, options: { judge: 'GOOD2BAD' } });
    },
  });
  define('chart-model.hasChartPlayOptions', {
    run: () => {
      chartAPI.hasChartPlayOptions({ version: 1, options: { random: 'RANDOM' } });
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
  define('chart-model.chartVisualOptionFieldsOf', {
    run: () => {
      chartAPI.chartVisualOptionFieldsOf(2);
    },
  });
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
    run: () => {
      chartAPI.buildChartOptionTimeline(BENCH_TEXT_CHART);
    },
  });
  define('chart-model.buildChartTextTimeline', {
    run: () => {
      chartAPI.buildChartTextTimeline(BENCH_TEXT_CHART);
    },
  });
  define('chart-model.pickChartText', {
    run: () => {
      chartAPI.pickChartText(BENCH_TEXT_TIMELINE, 1);
    },
  });
  define('chart-model.buildBmsonBGAEventTimeline', {
    run: () => {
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
    run: (fixtures) => {
      const chart = {
        ...fixtures.emptyBmsJSON,
        bms: { ...fixtures.emptyBmsJSON.bms, swBGA: { '61': '100:400:16:0:255,255,255,255 00010203' } },
        events: [{ measure: 0, position: [0, 1] as [number, number], channel: 'A5', value: '61' }],
      };
      chartAPI.buildKeyBoundBGATimeline(chart, chartAPI.createTimingResolver(chart));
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
    run: (fixtures) => {
      const chart = {
        ...fixtures.emptyBmsJSON,
        bms: { ...fixtures.emptyBmsJSON.bms, argb: { '01': '128,40,175,48' } },
        events: [
          { measure: 0, position: [0, 1] as [number, number], channel: 'A2', value: '01' },
          { measure: 1, position: [0, 1] as [number, number], channel: '0C', value: '80' },
        ],
      };
      chartAPI.buildBGAOpacityTimelines(chart, chartAPI.createTimingResolver(chart));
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
    run: (fixtures) => {
      chartAPI.measureToBeat(fixtures.sampleBmsJSON, 2, 0.5);
    },
  });
  define('chart-model.eventToBeat', {
    run: (fixtures) => {
      chartAPI.eventToBeat(fixtures.sampleBmsJSON, fixtures.eventA);
    },
  });
  define('chart-model.createBeatResolver', {
    run: (fixtures) => {
      chartAPI.createBeatResolver(fixtures.sampleBmsJSON);
    },
  });
  define('chart-model.sortEvents', {
    run: (fixtures) => {
      chartAPI.sortEvents(fixtures.sampleBmsJSON.events);
    },
  });
  define('chart-model.sortEventsInPlace', {
    run: (fixtures) => {
      chartAPI.sortEventsInPlace([...fixtures.sampleBmsJSON.events]);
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
    run: (fixtures) => {
      chartAPI.resolveChartPlayVariant({
        chartPath: 'sample.bme',
        events: fixtures.sampleBmsJSON.events,
        bms: fixtures.sampleBmsJSON.bms,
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
  let mainBPMChart: ReturnType<typeof chartAPI.resolveChart> | undefined;
  define('chart-model.resolveChartMainBPM', {
    run: (fixtures) => {
      mainBPMChart ??= chartAPI.resolveChart(fixtures.sampleBmsJSON, { chartPath: 'sample.bms' });
      chartAPI.resolveChartMainBPM(mainBPMChart);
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
    run: () => {
      chartAPI.collectBMSExWAVVolumeMultipliers({
        '01': 'v -200 kick.wav',
        '02': 'pv 0,-600 snare.wav',
      });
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
    run: () => {
      chartAPI.resolveBmsWAVResources(BENCH_EXWAV_CHART);
    },
  });
  define('chart-model.resolveReferencedBmsWAVResources', {
    run: () => {
      chartAPI.resolveReferencedBmsWAVResources(BENCH_EXWAV_CHART);
    },
  });
  define('chart-model.resolveBmsExWAVDeclarations', {
    run: () => {
      chartAPI.resolveBmsExWAVDeclarations(BENCH_EXWAV_CHART);
    },
  });
  define('chart-model.collectBmsWAVPlaybackModifiers', {
    run: () => {
      chartAPI.collectBmsWAVPlaybackModifiers(BENCH_EXWAV_CHART);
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
    run: () => {
      chartAPI.collectBmsWAVCmdVolumeMultipliers(['01 0A 64', '00 0A 2', '01 0B 127']);
    },
  });
  define('chart-model.collectBmsWAVVolumeMultipliers', {
    run: () => {
      chartAPI.collectBmsWAVVolumeMultipliers({
        bms: { ...BENCH_EXWAV_CHART.bms, wavCmds: ['01 01 33'] },
        resources: { ...BENCH_EXWAV_CHART.resources, wavGain: { '01': 0.77 } },
      });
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
    run: (fixtures) => {
      chartAPI.resolveBMSLongNotes(fixtures.sampleBmsJSON, { inferLNTypeWhenMissing: true });
    },
  });
  define('chart-model.collectLNOBJEndEvents', {
    run: (fixtures) => {
      chartAPI.collectLNOBJEndEvents(fixtures.sampleBmsJSON);
    },
  });
  define('chart-model.resolveLNOBJLongNotes', {
    run: (fixtures) => {
      chartAPI.resolveLNOBJLongNotes(fixtures.sampleBmsJSON);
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
    run: (fixtures) => {
      chartAPI.createChartFingerprintDocument(fixtures.sampleBmsJSON, BENCH_FINGERPRINT_OPTIONS);
    },
  });
  define('chart-model.createPlayFingerprintDocument', {
    run: (fixtures) => {
      chartAPI.createPlayFingerprintDocument(fixtures.sampleBmsJSON, BENCH_FINGERPRINT_OPTIONS);
    },
  });
  define('chart-model.canonicalizeFingerprintDocument', {
    run: (fixtures) => {
      chartAPI.canonicalizeFingerprintDocument(getBenchFingerprintDocument(fixtures.sampleBmsJSON));
    },
  });
  define('chart-model.computeChartFingerprint', {
    run: (fixtures) => {
      chartAPI.computeChartFingerprint(fixtures.sampleBmsJSON, BENCH_FINGERPRINT_OPTIONS);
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
    run: (fixtures) => {
      chartAPI.computeFingerprintOfDocument(getBenchFingerprintDocument(fixtures.sampleBmsJSON));
    },
  });
  define('chart-model.matchChartDocumentOutcome', {
    run: (fixtures) => {
      chartAPI.matchChartDocumentOutcome(
        getBenchFingerprintDocument(fixtures.sampleBmsJSON),
        getBenchPlayDocument(fixtures.sampleBmsJSON),
      );
    },
  });
  define('chart-model.computePlayFingerprint', {
    run: (fixtures) => {
      chartAPI.computePlayFingerprint(fixtures.sampleBmsJSON, BENCH_FINGERPRINT_OPTIONS);
    },
  });
  define('chart-model.drawRandomOutcomes', {
    run: (fixtures) => {
      chartAPI.drawRandomOutcomes(fixtures.controlFlowJSON, () => 0.25);
    },
  });
  define('chart-model.hasConditionalBlock', {
    run: (fixtures) => {
      chartAPI.hasConditionalBlock(fixtures.controlFlowJSON);
    },
  });
  define('chart-model.collectUndrawnControlFlow', {
    run: (fixtures) => {
      chartAPI.collectUndrawnControlFlow(fixtures.controlFlowJSON);
    },
  });
  define('chart-model.collectConditionalBranches', {
    run: (fixtures) => {
      chartAPI.collectConditionalBranches(fixtures.controlFlowJSON, benchRandomDraws(fixtures.controlFlowJSON));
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
    conditional: { block: 0, branch: index % 3 },
  }));
  define('chart-model.settleConditionalTiming', {
    run: () => {
      chartAPI.settleConditionalTiming(conditionalTempoChanges, [conditionalBlock]);
    },
  });
  define('chart-model.evaluateControlFlow', {
    run: (fixtures) => {
      chartAPI.evaluateControlFlow(fixtures.controlFlowJSON, benchRandomDraws(fixtures.controlFlowJSON));
    },
  });
  define('chart-model.hasControlFlow', {
    run: (fixtures) => {
      chartAPI.hasControlFlow(fixtures.controlFlowJSON);
    },
  });
  define('chart-model.createTimingResolver', {
    run: (fixtures) => {
      chartAPI.createTimingResolver(fixtures.sampleBmsJSON);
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
    run: (fixtures) => {
      chartAPI.createTimingBuildContext(fixtures.sampleBmsJSON);
    },
  });
  define('chart-model.createTimingResolverWithContext', {
    run: (fixtures) => {
      const context = chartAPI.createTimingBuildContext(fixtures.sampleBmsJSON);
      chartAPI.createTimingResolverWithContext(fixtures.sampleBmsJSON, context);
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
    run: (fixtures) => {
      const resolver = chartAPI.createTimingResolver(fixtures.sampleBmsJSON);
      chartAPI.collectSampleTriggers(fixtures.sampleBmsJSON, resolver, { inferBmsLNTypeWhenMissing: true });
    },
  });
  define('chart-model.collectSampleTriggersWithContext', {
    run: (fixtures) => {
      const context = chartAPI.createTimingBuildContext(fixtures.sampleBmsJSON);
      const resolver = chartAPI.createTimingResolverWithContext(fixtures.sampleBmsJSON, context);
      chartAPI.collectSampleTriggersWithContext(fixtures.sampleBmsJSON, resolver, context, {
        inferBmsLNTypeWhenMissing: true,
      });
    },
  });
  define('chart-model.createBmsonSamplePlaybackMap', {
    run: (fixtures) => {
      const context = chartAPI.createTimingBuildContext(fixtures.sampleBmsonJSON);
      const resolver = chartAPI.createTimingResolverWithContext(fixtures.sampleBmsonJSON, context);
      chartAPI.createBmsonSamplePlaybackMap(
        fixtures.sampleBmsonJSON,
        resolver,
        fixtures.sampleBmsonJSON.events,
        context.beatResolver,
      );
    },
  });
  define('chart-model.createMeasureTimeline', {
    run: (fixtures) => {
      const json = fixtures.sampleBmsJSON;
      chartAPI.createMeasureTimeline(json, chartAPI.createTimingResolver(json), chartAPI.createBeatResolver(json));
    },
  });
  define('chart-model.createBPMTimeline', {
    run: (fixtures) => {
      chartAPI.createBPMTimeline(fixtures.sampleBmsJSON, chartAPI.createTimingResolver(fixtures.sampleBmsJSON));
    },
  });
  define('chart-model.createScrollTimeline', {
    run: (fixtures) => {
      chartAPI.createScrollTimeline(fixtures.sampleBmsJSON, chartAPI.createBeatResolver(fixtures.sampleBmsJSON));
    },
  });
  define('chart-model.createSpeedTimeline', {
    run: (fixtures) => {
      chartAPI.createSpeedTimeline(fixtures.sampleBmsJSON, chartAPI.createBeatResolver(fixtures.sampleBmsJSON));
    },
  });
  define('chart-model.createStopBeatWindows', {
    run: (fixtures) => {
      chartAPI.createStopBeatWindows(chartAPI.createTimingResolver(fixtures.sampleBmsJSON));
    },
  });
  define('chart-model.createBeatAtSecondsResolver', {
    run: (fixtures) => {
      chartAPI.createBeatAtSecondsResolver(fixtures.sampleBmsJSON)(1.5);
    },
  });
  define('chart-model.createBeatAtSecondsResolverFromTimingResolver', {
    run: (fixtures) => {
      chartAPI.createBeatAtSecondsResolverFromTimingResolver(chartAPI.createTimingResolver(fixtures.sampleBmsJSON))(
        1.5,
      );
    },
  });
  define('chart-model.createMeasureBoundariesBeats', {
    run: (fixtures) => {
      chartAPI.createMeasureBoundariesBeats(
        fixtures.sampleBmsJSON,
        chartAPI.createBeatResolver(fixtures.sampleBmsJSON),
      );
    },
  });
  define('chart-model.buildBGATimelines', {
    run: (fixtures) => {
      chartAPI.buildBGATimelines(fixtures.sampleBmsJSON, chartAPI.createTimingResolver(fixtures.sampleBmsJSON));
    },
  });
  define('chart-model.buildBmsBGATimeline', {
    run: (fixtures) => {
      const json = fixtures.sampleBmsJSON;
      chartAPI.buildBmsBGATimeline(json.events, chartAPI.createTimingResolver(json), '04');
    },
  });
  define('chart-model.resolveChartLongNoteMode', {
    run: (fixtures) => {
      chartAPI.resolveChartLongNoteMode(fixtures.sampleBmsJSON);
      chartAPI.resolveChartLongNoteMode(BENCH_HDX_CHART);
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
    run: () => {
      chartAPI.planBMDSynthesis((BENCH_BMD_RESOLVED ??= chartAPI.resolveChart(BENCH_BMD_CHART)));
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
    run: (fixtures) => {
      const resolved = chartAPI.resolveChart(fixtures.sampleBmsJSON, { chartPath: 'sample.bms' });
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
    run: (fixtures) => {
      chartAPI.detectFootPedal(fixtures.sampleBmsJSON, '7', 'song.bms');
    },
  });
  define('chart-model.hasFootPedalPath', {
    run: () => {
      chartAPI.hasFootPedalPath('songs/FP/song.bms');
    },
  });
  define('chart-model.countScoredNotes', {
    run: (fixtures) => {
      chartAPI.countScoredNotes(fixtures.sampleBmsJSON, { chartPath: 'sample.bms', inferBmsLNTypeWhenMissing: true });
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
  const coverNotes = Array.from({ length: 1024 }, (_, index) => ({
    lane: `1${1 + (index % 7)}`,
    start: index,
    end: index % 3 === 0 ? index + 12 : undefined,
  }));
  const comparePlaces = (left: number, right: number): number => left - right;
  define('chart-model.createLaneCover', {
    run: () => {
      const covers = chartAPI.createLaneCover(coverNotes, comparePlaces);
      for (let place = 0; place < 1024; place += 4) covers('11', place);
    },
  });
  define('chart-model.isCountedNote', {
    run: () => {
      chartAPI.isCountedNote({ zoneInner: true });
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
}
