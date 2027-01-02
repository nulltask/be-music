import {
  DEFAULT_IMAGE_RESIZE_ALGORITHM,
  DEFAULT_TUI_NOTE_HEIGHT,
  isImageResizeAlgorithm,
  MAX_TUI_NOTE_HEIGHT,
  MIN_TUI_NOTE_HEIGHT,
  TUI_NOTE_HEIGHT_HALF,
  type ImageResizeAlgorithm,
  type TUINoteHeight,
} from '@be-music/player-engine/display';
import {
  isGaugePick,
  RULESET_IDS,
  type GaugePick,
  type GaugeType,
  type RulesetId,
} from '@be-music/player-engine/ruleset';
import {
  cliNumberOption,
  cliPathOption,
  describeCLIOptions,
  parseCLINumber,
  parseCLIOptions,
  type CLIOption,
  type CLIOptionSection,
} from '@be-music/shared-utils/cli';
import { HIGH_SPEED_STEP, MAX_HIGH_SPEED, MIN_HIGH_SPEED } from './config.ts';

export interface CLIArgs {
  input?: string;
  help: boolean;
  /** Every option the user gave, as spelled. */
  given: ReadonlySet<string>;
  /** The options given that an earlier version had and that change nothing any more. */
  ignored: string[];
  logFile?: string;
  auto: boolean;
  autoScratch: boolean;
  kittyGraphics: boolean;
  videoBGAStreaming: boolean;
  inferBmsLNTypeWhenMissing: boolean;
  showInvisibleNotes: boolean;
  compressor: boolean;
  compressorThresholdDb?: number;
  compressorRatio?: number;
  compressorAttackMs?: number;
  compressorReleaseMs?: number;
  compressorMakeupDb?: number;
  limiter: boolean;
  limiterCeilingDb?: number;
  limiterReleaseMs?: number;
  speed?: number;
  uiFPS: number;
  tuiVisibleNotesLimit: number;
  tuiNoteHeight: TUINoteHeight;
  imageResizeAlgorithm: ImageResizeAlgorithm;
  highSpeed?: number;
  judgeWindowMs?: number;
  /** Compat ruleset the engine judges under (`PlayerOptions.judgeRuleset`). Defaults to LR2. */
  judgeRuleset?: RulesetId;
  chartCompatibility?: 'kaleidbeat-1.0.4';
  bmsonTotalMode?: import('@be-music/player-engine/ruleset').BmsonTotalMode;
  /** What to do with a note at the very start of the chart (`resolveOpeningMeasureSeconds`). Defaults to `lr2`. */
  openingMeasure?: import('@be-music/player-engine/lanes').OpeningMeasure;
  /**
   * Gauge pick, in LR2's names; each ruleset maps it onto its own line-up. Defaults to `GROOVE`. Qualified with a source
   * (`lr2:HARD`), it runs that source's gauge under whichever ruleset judges.
   */
  gauge?: GaugePick;
  /** `false` keeps judging after a survival gauge empties (`PlayerOptions.endOnFailure`); omitted ends the play there. */
  endOnFailure?: boolean;
  debugActiveAudio: boolean;
  renderAudioPath?: string;
  /** A SoundFont file for a chart that needs one and brings none (`PlayerOptions.soundFontPath`). */
  soundFontPath?: string;
  audio: boolean;
  volume?: number;
  bgmVolume?: number;
  playVolume?: number;
  audioTailSeconds?: number;
  audioHeadPaddingMs?: number;
  audioLeadMs?: number;
  audioLeadMaxMs?: number;
  audioLeadStepUpMs?: number;
  audioLeadStepDownMs?: number;
  tui: boolean;
}

const DEFAULT_TUI_FPS = 60;
const DEFAULT_TUI_VISIBLE_NOTES_LIMIT = 8192;

/** Reads the command line. Throws for an option it does not know and for a value the option does not take. */
export function parseArgs(rawArgs: readonly string[]): CLIArgs {
  const args = createDefaultCLIArgs();
  const { positional, given } = parseCLIOptions(rawArgs, CLI_OPTIONS, args, 1);
  return { ...args, given, input: positional[0] };
}

/** The gauge types, in the order the CLI lists them. */
const CLI_GAUGES: readonly GaugeType[] = ['GROOVE', 'EASY', 'HARD', 'DEATH', 'DEATH-CORRECTED'];

function parseCLIRuleset(rawValue: string): RulesetId {
  const value = rawValue.trim().toLowerCase();
  const match = RULESET_IDS.find((ruleset) => ruleset === value);
  if (!match) {
    throw new Error(`Unknown --ruleset "${rawValue}". Expected one of: ${RULESET_IDS.join(', ')}.`);
  }
  return match;
}

function parseCLIGauge(rawValue: string): GaugePick {
  const trimmed = rawValue.trim();
  const colon = trimmed.indexOf(':');
  if (colon >= 0) {
    // `<source>:<NAME>`: that source's gauge, whatever ruleset judges (`lr2:HARD`, `beatoraja:EX-HARD`).
    const qualified = `${trimmed.slice(0, colon).toLowerCase()}:${trimmed.slice(colon + 1).toUpperCase()}`;
    if (!isGaugePick(qualified)) {
      throw new Error(
        `Unknown --gauge "${rawValue}". A qualified gauge is <source>:<NAME>, a gauge the source defines (lr2:HARD).`,
      );
    }
    return qualified;
  }
  const value = trimmed.toUpperCase();
  const match = CLI_GAUGES.find((gauge) => gauge === value);
  if (!match) {
    throw new Error(`Unknown --gauge "${rawValue}". Expected one of: ${CLI_GAUGES.join(', ')}.`);
  }
  return match;
}

function createDefaultCLIArgs(): CLIArgs {
  return {
    help: false,
    given: new Set(),
    ignored: [],
    auto: false,
    autoScratch: false,
    kittyGraphics: true,
    videoBGAStreaming: true,
    imageResizeAlgorithm: DEFAULT_IMAGE_RESIZE_ALGORITHM,
    inferBmsLNTypeWhenMissing: false,
    showInvisibleNotes: false,
    compressor: true,
    limiter: true,
    audio: true,
    volume: undefined,
    tui: true,
    uiFPS: DEFAULT_TUI_FPS,
    tuiVisibleNotesLimit: DEFAULT_TUI_VISIBLE_NOTES_LIMIT,
    tuiNoteHeight: DEFAULT_TUI_NOTE_HEIGHT,
    debugActiveAudio: false,
  };
}

function parseHighSpeedArg(raw: string): number {
  const parsed = parseCLINumber(raw, '--high-speed', { min: MIN_HIGH_SPEED, max: MAX_HIGH_SPEED });
  const steps = parsed / HIGH_SPEED_STEP;
  const roundedSteps = Math.round(steps);
  if (Math.abs(steps - roundedSteps) > 1e-9) {
    throw new Error(`--high-speed must be in ${HIGH_SPEED_STEP} increments`);
  }
  return roundedSteps * HIGH_SPEED_STEP;
}

function parseTUINoteHeightArg(raw: string): TUINoteHeight {
  if (raw === 'full') {
    return MAX_TUI_NOTE_HEIGHT;
  }
  if (raw === 'half') {
    return TUI_NOTE_HEIGHT_HALF;
  }
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed >= MIN_TUI_NOTE_HEIGHT && parsed <= MAX_TUI_NOTE_HEIGHT) {
    return parsed as TUINoteHeight;
  }
  throw new Error('--tui-note-height must be an integer from 1 to 8, or the alias full or half');
}

/** A pair that turns `member` on and off. */
function toggle(name: string, member: ToggleName, help?: string | readonly string[]): CLIOption<CLIArgs> {
  return {
    switches: {
      [`--${name}`]: (args) => void (args[member] = true),
      [`--no-${name}`]: (args) => void (args[member] = false),
    },
    ...(help === undefined ? {} : { help }),
  };
}
type ToggleName = {
  [Name in keyof CLIArgs]-?: CLIArgs[Name] extends boolean ? Name : never;
}[keyof CLIArgs];

/** An option whose value is one of `values`, by the text that chooses each. */
function choice<Value>(
  name: string,
  value: string,
  values: Readonly<Record<string, Value>>,
  store: (args: CLIArgs, value: Value) => void,
  help: string | readonly string[],
): CLIOption<CLIArgs> {
  const expects = `one of: ${Object.keys(values).join(', ')}`;
  return {
    names: [name],
    value,
    expects,
    read: (args, raw) => {
      if (!Object.hasOwn(values, raw)) throw new Error(`Unknown ${name} "${raw}". Expected ${expects}.`);
      store(args, values[raw]!);
    },
    help,
  };
}

const number = cliNumberOption<CLIArgs>;
const path = cliPathOption<CLIArgs>;

/** Every option of `bms-player`. One that is not here is an error, and the usage lists what is. */
const CLI_OPTIONS: readonly CLIOptionSection<CLIArgs>[] = [
  {
    title: 'Essential options:',
    options: [
      {
        switches: {
          '--auto': (args) => {
            args.auto = true;
            args.autoScratch = false;
          },
        },
        help: 'Enable auto play mode (default: off)',
      },
      {
        switches: {
          '--auto-scratch': (args) => {
            args.auto = false;
            args.autoScratch = true;
          },
        },
        help: 'Enable scratch auto mode (16ch/26ch only)',
      },
      number('--speed', '<rate>', 'speed', 'Playback speed multiplier (default: 1)', { above: 0 }),
      number('--tui-fps', '<value>', 'uiFPS', `Target TUI refresh rate while playing (default: ${DEFAULT_TUI_FPS})`, {
        above: 0,
      }),
      number(
        '--tui-visible-notes-limit',
        '<count>',
        'tuiVisibleNotesLimit',
        `Max notes considered in the visible render window (default: ${DEFAULT_TUI_VISIBLE_NOTES_LIMIT})`,
        { integer: true, above: 0 },
      ),
      {
        names: ['--tui-note-height'],
        value: '<level>',
        expects: 'an integer from 1 to 8, full or half',
        read: (args, raw) => void (args.tuiNoteHeight = parseTUINoteHeightArg(raw)),
        help: `Height of regular notes and judge line: 1-8, or full/half aliases (default: ${DEFAULT_TUI_NOTE_HEIGHT})`,
      },
      {
        names: ['--high-speed'],
        value: '<rate>',
        expects: 'a numeric value',
        read: (args, raw) => void (args.highSpeed = parseHighSpeedArg(raw)),
        help: 'TUI note fall speed multiplier, 0.5-10.0 in 0.5 steps (default: 1.0)',
      },
      toggle('audio', 'audio', [
        'Enable or disable in-game audio playback (default: on)',
        'Audio backend: node-web-audio-api (fixed)',
      ]),
      path(
        '--soundfont',
        'soundFontPath',
        'SoundFont for a .bmd chart or #MIDIFILE without one (default: fetched once and cached)',
      ),
      toggle('tui', 'tui', [
        'Enable or disable TUI play screen (default: on in TTY)',
        'When disabled, playback runs in AUTO mode and prints realtime trigger logs',
      ]),
      toggle('kitty-graphics', 'kittyGraphics', 'Kitty graphics protocol BGA rendering when supported (default: on)'),
      toggle('video-bga-streaming', 'videoBGAStreaming', [
        'Stream video BGA frames progressively (default: on)',
        'When disabled, the full video BGA is decoded before playback (legacy behavior)',
      ]),
      {
        names: ['--image-resize-algorithm'],
        value: '<nearest|lanczos>',
        expects: 'one of: nearest, lanczos',
        read: (args, raw) => {
          if (!isImageResizeAlgorithm(raw))
            throw new Error('--image-resize-algorithm must be one of: nearest, lanczos');
          args.imageResizeAlgorithm = raw;
        },
        help: `Resize algorithm for BGA/BANNER/STAGEFILE images (default: ${DEFAULT_IMAGE_RESIZE_ALGORITHM})`,
      },
      path('--log-file', 'logFile', [
        'Write structured NDJSON logs to a file',
        'Default: ~/.be-music/logs/player.ndjson',
      ]),
      { switches: { '--help': showHelp, '-h': showHelp }, help: 'Show this help' },
    ],
  },
  {
    title: 'Advanced tuning:',
    options: [
      toggle(
        'show-invisible-notes',
        'showInvisibleNotes',
        'Show invisible channels (31-39/41-49) in TUI as green notes (default: off)',
      ),
      toggle('ln-type-auto', 'inferBmsLNTypeWhenMissing', 'Auto-detect omitted BMS #LNTYPE (default: off, Type 1)'),
      path('--render-audio', 'renderAudioPath', 'Render audio preview before playing'),
      number(
        '--volume',
        '<value>',
        'volume',
        'Global volume multiplier applied before bus-specific volumes (default: 1)',
        { min: 0 },
      ),
      number(
        '--bgm-volume',
        '<value>',
        'bgmVolume',
        'Volume multiplier for non-play lanes (default: 1, 0 disables BGM)',
        { min: 0 },
      ),
      number(
        ['--key-volume', '--play-volume'],
        '<value>',
        'playVolume',
        'Volume multiplier for playable/key sounds (default: 1)',
        { min: 0 },
      ),
      number(
        '--audio-tail',
        '<seconds>',
        'audioTailSeconds',
        'Audio tail length when rendering playback buffer (default: 1.5)',
        { min: 0 },
      ),
      toggle('compressor', 'compressor', 'Enable or disable output compressor (default: on)'),
      number(
        '--compressor-threshold-db',
        '<db>',
        'compressorThresholdDb',
        'Compressor threshold in dBFS (default: -12)',
        { max: 0 },
      ),
      number('--compressor-ratio', '<ratio>', 'compressorRatio', 'Compressor ratio (default: 2.5)', { min: 1 }),
      number('--compressor-attack-ms', '<ms>', 'compressorAttackMs', 'Compressor attack time in ms (default: 8)', {
        above: 0,
      }),
      number('--compressor-release-ms', '<ms>', 'compressorReleaseMs', 'Compressor release time in ms (default: 120)', {
        above: 0,
      }),
      number('--compressor-makeup-db', '<db>', 'compressorMakeupDb', 'Compressor makeup gain in dB (default: 0)'),
      toggle('limiter', 'limiter', 'Enable or disable output limiter (default: on)'),
      number('--limiter-ceiling-db', '<db>', 'limiterCeilingDb', 'Limiter ceiling in dBFS (default: -0.3)', { max: 0 }),
      number('--limiter-release-ms', '<ms>', 'limiterReleaseMs', 'Limiter release time in ms (default: 80)', {
        above: 0,
      }),
      number(
        '--audio-head-padding-ms',
        '<ms>',
        'audioHeadPaddingMs',
        'Silent head padding before chart start (default: 0)',
        { min: 0 },
      ),
      number('--audio-lead-ms', '<ms>', 'audioLeadMs', 'Base lead time for real-time mixer scheduling (default: 10)', {
        above: 0,
      }),
      number(
        '--audio-lead-max-ms',
        '<ms>',
        'audioLeadMaxMs',
        'Maximum adaptive lead time under heavy load (default: 32)',
        { above: 0 },
      ),
      number('--audio-lead-step-up-ms', '<ms>', 'audioLeadStepUpMs', 'Adaptive lead increment step (default: 1.5)', {
        above: 0,
      }),
      number(
        '--audio-lead-step-down-ms',
        '<ms>',
        'audioLeadStepDownMs',
        'Adaptive lead decrement step (default: 0.5)',
        { above: 0 },
      ),
    ],
  },
  {
    title: 'Developer/debug:',
    options: [
      {
        switches: { '--debug-active-audio': (args) => void (args.debugActiveAudio = true) },
        help: 'Show currently sounding key-sound filenames on play screen (default: off)',
      },
      choice(
        '--bmson-total-mode',
        '<mode>',
        { beatoraja: 'beatoraja', spec: 'spec' } as const,
        (args, mode) => void (args.bmsonTotalMode = mode),
        'bmson TOTAL 0: beatoraja (default) | spec (no recovery)',
      ),
      choice(
        '--opening-measure',
        '<mode>',
        { lr2: 'lr2', off: 'OFF' } as const,
        (args, mode) => void (args.openingMeasure = mode),
        'Chart with a note at its very start: lr2 (default, one measure later) | off',
      ),
      choice(
        '--chart-compatibility',
        '<version>',
        { 'kaleidbeat-1.0.4': 'kaleidbeat-1.0.4' } as const,
        (args, version) => void (args.chartCompatibility = version),
        'kaleidbeat-1.0.4: use KaleidBeat branch and keyboard handling',
      ),
      {
        names: ['--ruleset'],
        value: '<name>',
        expects: `one of: ${RULESET_IDS.join(', ')}`,
        read: (args, raw) => void (args.judgeRuleset = parseCLIRuleset(raw)),
        help: 'Compat ruleset: lr2 (default) | beatoraja | dx | plugout',
      },
      {
        names: ['--gauge'],
        value: '<name>',
        expects: `one of: ${CLI_GAUGES.join(', ')}`,
        read: (args, raw) => void (args.gauge = parseCLIGauge(raw)),
        help: [
          `Gauge: GROOVE (default) | ${CLI_GAUGES.slice(1).join(' | ')},`,
          "or <source>:<NAME> for a source's gauge under any ruleset (lr2:HARD, beatoraja:EX-HARD)",
        ],
      },
      {
        switches: { '--no-end-on-failure': (args) => void (args.endOnFailure = false) },
        help: 'Keep playing after a survival gauge empties (default: the play ends there)',
      },
      number('--debug-judge-window', '<ms>', 'judgeWindowMs', 'Override BAD window for debugging', { above: 0 }),
    ],
  },
  {
    title: 'Options of earlier versions:',
    options: [
      // Music Select always plays the preview.
      { switches: { '--preview': () => undefined, '--preview-audio': () => undefined } },
      {
        names: ['--judge-window', '--audio-offset-ms'],
        value: '<ms>',
        expects: 'a value',
        read: (args, _raw, name) => void args.ignored.push(name),
      },
      { names: ['--no-preview', '--no-preview-audio'], removed: 'music preview is always enabled' },
      { names: ['--audio-backend'], removed: 'node-web-audio-api is always used' },
      {
        names: ['--audio-io-buffer-ms', '--audio-io-high-water-ms', '--audio-io-low-water-ms'],
        removed: 'audio-io backend has been removed',
      },
      { names: ['--audify-high-water-ms', '--audify-low-water-ms'], removed: 'audify backend has been removed' },
      {
        names: ['--speaker-buffer-size', '--speaker-samples-per-frame'],
        removed: 'speaker backend has been removed',
      },
    ],
  },
];

function showHelp(args: CLIArgs): void {
  args.help = true;
}

export function printUsage(): void {
  process.stdout.write(
    [
      'Usage: bms-player <input.(bms|bme|bml|pms|mbm|bmc|bmd|bmson|n2s|lrs|json)|directory> [options]',
      ...describeCLIOptions(CLI_OPTIONS),
    ].join('\n') + '\n',
  );
}
