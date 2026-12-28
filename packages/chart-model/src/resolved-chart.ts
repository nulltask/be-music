import { resolveDummyNotes, resolvePotionNotes } from './potion-dummy-notes.ts';
import {
  normalizeChannel,
  normalizeObjectKey,
  resolveBMSBase,
  type BeMusicEvent,
  type ChartDiagnostic,
  type BeMusicJSON,
  type BeMusicSourceFormat,
  type BMSControlFlowEntry,
} from '@be-music/chart-source';
import { buildBGATimelines, type BGATimelines } from './bga.ts';
import { collectChartDiagnostics } from './chart-diagnostics.ts';
import { hasControlFlow, type RandomDraws } from './control-flow.ts';
import {
  isBmsBGMVolumeChangeChannel,
  isBMSDynamicVolumeChangeChannel,
  isBMSKeyVolumeChangeChannel,
  parseBMSDynamicVolumeGain,
  resolveChartPlayVariant,
  type BeatResolver,
  type ChartPlayVariant,
} from './index.ts';
import { resolveChartLongNoteMode, type LongNoteMode } from './note-rules.ts';
import { getPlayModeLayouts, type PlayModeLayout } from './play-modes.ts';
import { collectAuthoredChannels, resolvePlayVariantOfChannels } from './play-variant.ts';
import {
  isCountedNote,
  resolveInvisibleNotes,
  resolveJudgedNoteEntries,
  resolveJudgedNotes,
  dropCoveredMines,
  resolveMineNotes,
  type ResolvedNote,
  type ResolvedNoteContext,
  type ResolvedNoteLists,
  variantUsesFreeZone,
} from './resolved-notes.ts';
import { collectSampleTriggersOfNotes, type TimedSampleTrigger } from './sample-triggers.ts';
import {
  createMeasureBoundariesBeats,
  createScrollTimeline,
  createSpeedTimeline,
  type ScrollTimelinePoint,
  type SpeedTimelinePoint,
} from './timelines.ts';
import {
  createTimingBuildContext,
  createTimingResolverWithContext,
  type TempoReversalPoint,
  type TimingResolver,
} from './timing.ts';

export interface ResolveChartOptions {
  /**
   * The `#RANDOM` / `#SWITCH` outcomes the chart was resolved with (`drawRandomOutcomes`), recorded on the result for
   * the replay and the RANDOM summary. `resolveChart` does not apply them: resolve the control flow first
   * (`resolveBMSControlFlowWithDraws` in `@be-music/chart-parser`, or `resolvePlayChart` in `@be-music/player-engine`).
   */
  randomDraws?: RandomDraws;
  /** The chart's path or extension (`.pms` names 9 KEY). Only consulted when `playVariant` is omitted. */
  chartPath?: string;
  /** A replay retains the original lane interpretation even if the file moved. */
  recordedLaneMode?: string;
  /** The play variant, when the host already decided it. Defaults to `resolveChartPlayVariant` over the chart. */
  playVariant?: ChartPlayVariant;
  /**
   * Infer `#LNTYPE 1` for `5x` / `6x` long notes when the chart declares no `#LNTYPE` (the browser hosts' choice);
   * otherwise such a chart reads `5x` / `6x` the strict way. Defaults to `false`, the engine's default.
   */
  inferBmsLNTypeWhenMissing?: boolean;
  /**
   * Keep every mine the chart has: those a note takes the place of (`dropCoveredMines`), and all that share a position.
   * For a replay recorded with them, and for a chart whose objects go into another chart. Defaults to `false`.
   */
  keepCoveredMines?: boolean;
  /**
   * Keep the notes that start inside a long note of their lane or at its end, which are otherwise left out. For a replay
   * recorded with them. Defaults to `false`.
   */
  keepCoveredNotes?: boolean;
}

/** The judge-rank inputs a ruleset turns into judge windows. Raw chart values: each ruleset applies its own defaults. */
export interface ResolvedJudgeRank {
  /** `#RANK` (BMS) or the parsed rank, when the chart has one. */
  readonly rank?: number;
  /** `#DEFEXRANK` (BMS) or `info.judge_rank` (bmson), when the chart has one. */
  readonly exRank?: number;
  /** `#EXRANKxx` changes placed on channel `A0` (BMS), in time order, with the raw `#EXRANK` value (100 = NORMAL). */
  readonly changes: ReadonlyArray<{
    readonly seconds: number;
    readonly exRankValue: number;
    readonly event: BeMusicEvent;
  }>;
}

/** A BMS dynamic volume change (`#xxx97` BGM / `#xxx98` key sounds). */
export interface ResolvedVolumeChange {
  readonly seconds: number;
  /** Which bus the change scales: `bgm` (channel `97`) or `play` (channel `98`, the key sounds). */
  readonly bus: 'bgm' | 'play';
  /** Linear gain (`parseBMSDynamicVolumeGain`). */
  readonly gain: number;
  readonly event: BeMusicEvent;
}

/** The chart's TOTAL as authored. */
export interface ResolvedTotal {
  /** `#TOTAL` (BMS) or `info.total` (bmson), when the chart has a finite one. */
  readonly value?: number;
  /** `absolute` for BMS `#TOTAL`; `percent` for bmson, whose `total` is a percentage of the ruleset's default TOTAL. */
  readonly unit: 'absolute' | 'percent';
}

/**
 * A chart ready to play: the Resolved layer every player-side consumer reads, built once from the Source layer
 * (`BeMusicJSON`) by {@link resolveChart}. Control flow is decided (the draws are recorded), the lane mode is fixed,
 * long notes, mines, invisible objects, FREE ZONE and duplicate notes are resolved, and every time is in seconds after
 * BPM / STOP / `#STP`. Consumers never re-read the format rules from the source chart.
 *
 * The heavy parts (notes, triggers, timelines) are computed on first access and then kept, so a consumer only pays for
 * what it reads. The value is deterministic: the same source and options always give the same result.
 */
export interface ResolvedChart {
  /** The (control-flow-resolved) source chart this was resolved from: metadata, resources and raw sections. */
  readonly source: BeMusicJSON;
  readonly sourceFormat: BeMusicSourceFormat;
  /** Nonfatal warnings from parsing and resolving this chart. */
  readonly diagnostics: readonly ChartDiagnostic[];
  /** The `#RANDOM` / `#SWITCH` outcomes the source was resolved with (`[]` when the chart had none or none were given). */
  readonly randomDraws: RandomDraws;
  /**
   * `true` when the source still carries `#RANDOM` / `#SWITCH` control flow. Only the content outside it is then
   * resolved. A song list shows that before any draw, with the `#CONDITIONAL` defaults no draw decides taken out of the
   * control flow first (`resolveUndrawnControlFlow` in `@be-music/chart-parser`); a play must resolve all of it.
   */
  readonly hasUnresolvedControlFlow: boolean;
  /** The object-ID base (`#BASE 62` or 36) keysound and resource keys are normalized under. */
  readonly idBase: 36 | 62;
  /** KaleidBeat pedal input, distinct from scratch and BM98 FREE ZONE. */
  readonly footPedalChannel?: '17' | '26';
  readonly playVariant: ChartPlayVariant;
  /** The play-mode table layouts of `playVariant` (two for 9 KEY: PMS-STD and BME-type). */
  readonly layouts: ReadonlyArray<PlayModeLayout>;
  /** The chart-level long-note mode (`#LNMODE` / bmson `info.ln_type`, otherwise LN). */
  readonly lnMode: LongNoteMode;
  readonly inferBmsLNTypeWhenMissing: boolean;
  readonly beatResolver: BeatResolver;
  /** The tempo map: BPM points, STOP / `#STP` points, beat → seconds. */
  readonly timing: TimingResolver;
  /**
   * The LR2 negative-BPM reversal (`timing.reversal`): where the first negative `#BPMxx` arms the reverse scroll and
   * the event pump freezes. Absent when the chart has none. See docs/bms-spec.md "Negative BPM".
   */
  readonly reversal: TempoReversalPoint | undefined;
  /** The source events in chart order (`sortEvents`). */
  readonly sortedEvents: ReadonlyArray<BeMusicEvent>;
  /** Judged notes (`tap` / `ln`), one per lane and position. */
  readonly notes: ReadonlyArray<ResolvedNote>;
  /** Duplicate notes that lost their lane and position to a judged note but carry another keysound. */
  readonly shadowedNotes: ReadonlyArray<ResolvedNote>;
  /**
   * The objects on a bmson lane that are background sounds, because a long note of the lane leaves no place for them as
   * notes. Their `sampleTriggers` are on channel `01`. Empty for other formats, where such an object does not sound.
   */
  readonly coveredBmsonEvents: ReadonlySet<BeMusicEvent>;
  readonly mines: ReadonlyArray<ResolvedNote>;
  /** KaleidBeat potion notes (`Fx` / `Gx`): held through, they refill the gauge. Never scored. */
  readonly potions: ReadonlyArray<ResolvedNote>;
  /** KaleidBeat dummy notes (`Hx`-`Ox`): drawn like the tap, long note, mine or potion they copy, never judged. */
  readonly dummyNotes: ReadonlyArray<ResolvedNote>;
  readonly invisibleNotes: ReadonlyArray<ResolvedNote>;
  /**
   * Every sound the chart triggers by itself or from a lane: BGM (`01`), lane keysounds and invisible objects, with
   * `#LNOBJ` ends and suppressed `#LNTYPE` halves left out and bmson slices resolved. Mines are not included.
   */
  readonly sampleTriggers: ReadonlyArray<TimedSampleTrigger>;
  /** BMS dynamic volume changes (97 / 98), in chart order; a bmson chart has none unless stitched from BMS stages. */
  readonly volumeChanges: ReadonlyArray<ResolvedVolumeChange>;
  /** BGA cues (base / layer / layer 2 / POOR), BMS channels and bmson `bga` alike. */
  readonly bga: BGATimelines;
  readonly scroll: ReadonlyArray<ScrollTimelinePoint>;
  readonly speed: ReadonlyArray<SpeedTimelinePoint>;
  /** Bar-line beats; empty when the chart suppresses them (bmson `lines: []`). */
  readonly barLines: ReadonlyArray<number>;
  readonly barLinesSuppressed: boolean;
  readonly judgeRank: ResolvedJudgeRank;
  readonly total: ResolvedTotal;
  /** When the last judged note, mine or invisible object ends, in seconds. */
  readonly lastNoteSeconds: number;
}

// Qwilight BMSCompiler.GetBMSInput packs sparse lanes into an ordinary scratchless keyboard.
// Keep the input document intact so writing BMS still uses the authored channel numbers.
export function normalizeQwilightKeyboard(chart: BeMusicJSON): BeMusicJSON {
  const count = chart.bms.keyMode;
  if (chart.sourceFormat !== 'bms' || !count) return chart;
  const lanes = count === 4 ? '1245' : count === 6 ? '123589' : '61234589';
  /** The packed channel; the channel itself for one that is no lane, `undefined` for a lane the keyboard leaves out. */
  const pack = (raw: string): string | undefined => {
    const channel = normalizeChannel(raw);
    if (!/^[1-6D-O][1-9]$/.test(channel)) return raw;
    const slot = lanes.indexOf(channel[1]!);
    if (slot < 0 || !'135DFHJLN'.includes(channel[0]!)) return undefined;
    return channel[0]! + String(slot + 1);
  };
  const packEvents = (source: readonly BeMusicEvent[]): BeMusicEvent[] => {
    const events: BeMusicEvent[] = [];
    for (const event of source) {
      const channel = pack(event.channel);
      if (channel !== undefined) events.push(channel === event.channel ? event : { ...event, channel });
    }
    return events;
  };
  const events = packEvents(chart.events);
  const bms = {
    ...chart.bms,
    // The lines inside `#RANDOM` / `#SWITCH` / `#CONDITIONAL` hold the same keyboard's lanes.
    controlFlow: chart.bms.controlFlow.flatMap((entry): BMSControlFlowEntry[] => {
      if (entry.kind !== 'object') return [entry];
      const channel = pack(entry.channel);
      return channel === undefined ? [] : [{ ...entry, channel, events: packEvents(entry.events) }];
    }),
  };
  delete bms.keyMode;
  return {
    ...chart,
    bms,
    events,
    bmson: { ...chart.bmson, info: { ...chart.bmson.info, modeHint: `generic-${count}keys` } },
  };
}

/**
 * The single Source → Resolved step: resolves `chart` for play and returns its {@link ResolvedChart}.
 *
 * `chart` should already carry no control flow (resolve it with `resolveBMSControlFlowWithDraws` or `resolvePlayChart`
 * and pass the draws as `options.randomDraws`); a chart that still does is resolved from the content outside its control
 * flow only.
 */
export function resolveChart(chart: BeMusicJSON, options: ResolveChartOptions = {}): ResolvedChart {
  return new LazyResolvedChart(normalizeQwilightKeyboard(chart), options);
}

/** What {@link countScoredNotes} reports: the scored notes and the play variant they were resolved under. */
export interface ScoredNoteCount {
  /**
   * The notes the engine scores: the judged notes without FREE ZONE ones (a long note counts once). A judged FREE ZONE
   * counts once and the taps inside it do not.
   */
  readonly notes: number;
  readonly playVariant: ChartPlayVariant;
}

/** Notes carry their time in seconds; counting them needs none, so this stands in for a BPM / STOP timing resolver. */
const NO_SECONDS = { beatToSeconds: () => 0 } as unknown as TimingResolver;

// KaleidBeat format manual: PMS wins. A bare extension cannot distinguish a nanasi pedal from BM98 FREE ZONE.
export function detectFootPedal(
  chart: {
    sourceFormat?: string;
    bms?: Pick<BeMusicJSON['bms'], 'player' | 'channel26Role'>;
    events: readonly { channel: string }[];
  },
  variant: ChartPlayVariant,
  path?: string,
): '17' | '26' | undefined {
  return detectFootPedalOfChannels(chart, () => collectAuthoredChannels(chart.events), variant, path);
}

/** {@link detectFootPedal} for a caller that keeps the chart's channels. */
function detectFootPedalOfChannels(
  chart: { sourceFormat?: string; bms?: Pick<BeMusicJSON['bms'], 'player' | 'channel26Role'> },
  listChannels: () => ReadonlySet<string>,
  variant: ChartPlayVariant,
  path: string | undefined,
): '17' | '26' | undefined {
  if (chart.sourceFormat !== 'bms' && chart.bms?.channel26Role !== 'pedal') return undefined;
  if (!variantUsesFreeZone(variant) || (path !== undefined && /\.pms$/i.test(path))) return undefined;
  const { key, zone, secondKey, secondScratch, secondZone } = readPedalLanes(listChannels());
  if (secondKey || secondZone) return undefined;
  if (secondScratch) return key && chart.bms?.channel26Role !== 'scratch' ? '26' : undefined;
  return zone && chart.sourceFormat === 'bms' && hasFootPedalPath(path) ? '17' : undefined;
}

/** Which of the lanes that decide a foot pedal hold notes. */
export interface PedalLanes {
  /** A 1P key: `11`-`15`, `18`, `19` or their `5x`. */
  key: boolean;
  /** The 1P FREE ZONE (`17` / `57`). */
  zone: boolean;
  secondKey: boolean;
  /** The 2P scratch (`26` / `66`). */
  secondScratch: boolean;
  secondZone: boolean;
}

/** Reads the {@link PedalLanes} of a chart from the channels its objects are on. Not part of the package API. */
export function readPedalLanes(channels: Iterable<string>): PedalLanes {
  const lanes: PedalLanes = { key: false, zone: false, secondKey: false, secondScratch: false, secondZone: false };
  for (const channel of channels) {
    if (channel.length !== 2) continue;
    const side = channel.charCodeAt(0);
    const lane = channel.charCodeAt(1);
    if (lane < 0x31 || lane > 0x39) continue;
    if (side === 0x31 || side === 0x35) {
      if (lane === 0x37) lanes.zone = true;
      else if (lane !== 0x36) lanes.key = true;
    } else if (side === 0x32 || side === 0x36) {
      if (lane === 0x37) lanes.secondZone = true;
      else if (lane === 0x36) lanes.secondScratch = true;
      else lanes.secondKey = true;
    }
  }
  return lanes;
}

/** Whether a chart's file or folder name marks channel 17 as nanasi's foot pedal. */
export function hasFootPedalPath(path: string | undefined): boolean {
  return /fp|pedal/i.test(path ?? '');
}

/**
 * How many notes a chart scores, as `resolveChart(chart, options).notes` counts them without its FREE ZONE notes, and
 * the play variant that decided FREE ZONE. A song list needs only the count, so this resolves the same judged notes
 * without timing every one of them.
 */
export function countScoredNotes(
  chart: BeMusicJSON,
  options: Omit<ResolveChartOptions, 'randomDraws'> = {},
): ScoredNoteCount {
  chart = normalizeQwilightKeyboard(chart);
  const playVariant =
    options.playVariant ??
    resolveChartPlayVariant({
      chartPath: options.chartPath,
      events: chart.events,
      bms: chart.bms,
      bmson: chart.bmson,
      lrx: chart.lrx,
    });
  const context = createTimingBuildContext(chart);
  const { notes } = resolveJudgedNoteEntries({
    json: chart,
    timing: NO_SECONDS,
    beatResolver: context.beatResolver,
    sortedEvents: context.sortedEvents,
    idBase: resolveBMSBase(chart),
    resolvePlayVariant: () => playVariant,
    freeZone:
      (options.recordedLaneMode === undefined || options.recordedLaneMode === 'FOOTPEDAL') &&
      detectFootPedal(chart, playVariant, options.recordedLaneMode === 'FOOTPEDAL' ? 'FP' : options.chartPath) === '17'
        ? false
        : undefined,
    inferBmsLNTypeWhenMissing: options.inferBmsLNTypeWhenMissing === true,
  });
  let count = 0;
  for (const note of notes) {
    if (isCountedNote(note)) {
      count += 1;
    }
  }
  return { notes: count, playVariant };
}

const NO_EVENTS: ReadonlySet<BeMusicEvent> = new Set();

class LazyResolvedChart implements ResolvedChart {
  readonly source: BeMusicJSON;
  readonly sourceFormat: BeMusicSourceFormat;
  readonly randomDraws: RandomDraws;
  readonly hasUnresolvedControlFlow: boolean;
  readonly idBase: 36 | 62;
  readonly inferBmsLNTypeWhenMissing: boolean;
  readonly beatResolver: BeatResolver;
  readonly sortedEvents: ReadonlyArray<BeMusicEvent>;
  readonly timing: TimingResolver;
  readonly reversal: TempoReversalPoint | undefined;
  private readonly playVariantInput: ChartPlayVariant | undefined;
  private readonly recordedLaneMode: string | undefined;
  private readonly chartPath: string | undefined;
  private readonly keepCoveredMines: boolean;
  private readonly keepCoveredNotes: boolean;
  private authoredChannelsCache: ReadonlySet<string> | undefined;
  private playVariantCache: ChartPlayVariant | undefined;
  private footPedalCache: { readonly channel: '17' | '26' | undefined } | undefined;
  private judgedCache: ResolvedNoteLists | undefined;
  private diagnosticsCache: ChartDiagnostic[] | undefined;
  private readonly droppedStackedNotes: BeMusicEvent[] = [];
  private minesCache: ResolvedNote[] | undefined;
  private potionsCache: ResolvedNote[] | undefined;
  private dummyCache: ResolvedNote[] | undefined;
  private invisibleCache: ResolvedNote[] | undefined;
  private triggersCache: TimedSampleTrigger[] | undefined;
  private bgaCache: BGATimelines | undefined;
  private volumeCache: ResolvedVolumeChange[] | undefined;
  private scrollCache: ScrollTimelinePoint[] | undefined;
  private speedCache: SpeedTimelinePoint[] | undefined;
  private barLinesCache: number[] | undefined;
  private judgeRankCache: ResolvedJudgeRank | undefined;

  constructor(chart: BeMusicJSON, options: ResolveChartOptions) {
    this.source = chart;
    this.sourceFormat = chart.sourceFormat;
    this.randomDraws = options.randomDraws ?? [];
    this.hasUnresolvedControlFlow = hasControlFlow(chart);
    this.idBase = resolveBMSBase(chart);
    this.playVariantInput = options.playVariant;
    this.chartPath = options.chartPath;
    this.recordedLaneMode = options.recordedLaneMode;
    this.keepCoveredMines = options.keepCoveredMines === true;
    this.keepCoveredNotes = options.keepCoveredNotes === true;
    this.inferBmsLNTypeWhenMissing = options.inferBmsLNTypeWhenMissing === true;
    const context = createTimingBuildContext(chart);
    this.beatResolver = context.beatResolver;
    this.sortedEvents = context.sortedEvents;
    this.timing = createTimingResolverWithContext(chart, context);
    this.reversal = this.timing.reversal;
  }

  get diagnostics(): readonly ChartDiagnostic[] {
    if (this.diagnosticsCache === undefined) {
      if (this.sourceFormat === 'bmson') this.judged();
      this.diagnosticsCache = collectChartDiagnostics(this, this.droppedStackedNotes);
    }
    return this.diagnosticsCache;
  }

  get playVariant(): ChartPlayVariant {
    this.playVariantCache ??=
      this.playVariantInput ??
      resolvePlayVariantOfChannels(
        { chartPath: this.chartPath, bms: this.source.bms, bmson: this.source.bmson, lrx: this.source.lrx },
        this.listAuthoredChannels,
      );
    return this.playVariantCache;
  }

  private readonly listAuthoredChannels = (): ReadonlySet<string> =>
    (this.authoredChannelsCache ??= collectAuthoredChannels(this.source.events));

  get footPedalChannel() {
    if (this.footPedalCache === undefined) {
      const recorded = this.recordedLaneMode;
      this.footPedalCache = {
        channel:
          recorded !== undefined && recorded !== 'FOOTPEDAL'
            ? undefined
            : detectFootPedalOfChannels(
                // A recorded pedal is one whatever the chart says of its channel 26.
                recorded === 'FOOTPEDAL' ? { sourceFormat: 'bms' } : this.source,
                this.listAuthoredChannels,
                this.playVariant,
                recorded === 'FOOTPEDAL' ? 'FP' : this.chartPath,
              ),
      };
    }
    return this.footPedalCache.channel;
  }

  get layouts(): ReadonlyArray<PlayModeLayout> {
    return getPlayModeLayouts(this.playVariant);
  }

  get lnMode(): LongNoteMode {
    return resolveChartLongNoteMode(this.source);
  }

  get notes(): ReadonlyArray<ResolvedNote> {
    return this.judged().notes;
  }

  get shadowedNotes(): ReadonlyArray<ResolvedNote> {
    return this.judged().shadowedNotes;
  }

  get coveredBmsonEvents(): ReadonlySet<BeMusicEvent> {
    return this.judged().coveredBmsonEvents ?? NO_EVENTS;
  }

  get mines(): ReadonlyArray<ResolvedNote> {
    this.minesCache ??= this.keepCoveredMines
      ? resolveMineNotes(this.noteContext(), true)
      : dropCoveredMines(resolveMineNotes(this.noteContext()), this.notes);
    return this.minesCache;
  }

  get potions(): ReadonlyArray<ResolvedNote> {
    this.potionsCache ??= resolvePotionNotes(this.noteContext());
    return this.potionsCache;
  }

  get dummyNotes(): ReadonlyArray<ResolvedNote> {
    this.dummyCache ??= resolveDummyNotes(this.noteContext());
    return this.dummyCache;
  }

  get invisibleNotes(): ReadonlyArray<ResolvedNote> {
    this.invisibleCache ??= resolveInvisibleNotes(this.noteContext());
    return this.invisibleCache;
  }

  get sampleTriggers(): ReadonlyArray<TimedSampleTrigger> {
    this.triggersCache ??= collectSampleTriggersOfNotes(
      this.source,
      this.timing,
      { sortedEvents: this.sortedEvents as BeMusicEvent[], beatResolver: this.beatResolver },
      { inferBmsLNTypeWhenMissing: this.inferBmsLNTypeWhenMissing },
      () => this.judged(),
    );
    return this.triggersCache;
  }

  get volumeChanges(): ReadonlyArray<ResolvedVolumeChange> {
    this.volumeCache ??= resolveVolumeChanges(this.source, this.sortedEvents, this.timing);
    return this.volumeCache;
  }

  get bga(): BGATimelines {
    this.bgaCache ??= buildBGATimelines(this.source, this.timing);
    return this.bgaCache;
  }

  get scroll(): ReadonlyArray<ScrollTimelinePoint> {
    this.scrollCache ??= createScrollTimeline(this.source, this.beatResolver);
    return this.scrollCache;
  }

  get speed(): ReadonlyArray<SpeedTimelinePoint> {
    this.speedCache ??= createSpeedTimeline(this.source, this.beatResolver);
    return this.speedCache;
  }

  get barLinesSuppressed(): boolean {
    return this.source.bmson.barlinesSuppressed === true;
  }

  get barLines(): ReadonlyArray<number> {
    this.barLinesCache ??= this.barLinesSuppressed ? [] : createMeasureBoundariesBeats(this.source, this.beatResolver);
    return this.barLinesCache;
  }

  get judgeRank(): ResolvedJudgeRank {
    this.judgeRankCache ??= resolveJudgeRank(this.source, this.sortedEvents, this.timing, this.idBase);
    return this.judgeRankCache;
  }

  get total(): ResolvedTotal {
    return resolveTotalFacts(this.source);
  }

  get lastNoteSeconds(): number {
    let last = 0;
    for (const note of this.notes) {
      const end =
        typeof note.endSeconds === 'number' && Number.isFinite(note.endSeconds) && note.endSeconds > note.seconds
          ? note.endSeconds
          : note.seconds;
      if (end > last) {
        last = end;
      }
    }
    return Math.max(last, this.mines.at(-1)?.seconds ?? 0, this.invisibleNotes.at(-1)?.seconds ?? 0);
  }

  private judged(): ResolvedNoteLists {
    this.judgedCache ??= resolveJudgedNotes(this.noteContext(), this.droppedStackedNotes);
    return this.judgedCache;
  }

  private noteContext(): ResolvedNoteContext {
    return {
      json: this.source,
      timing: this.timing,
      beatResolver: this.beatResolver,
      sortedEvents: this.sortedEvents,
      idBase: this.idBase,
      resolvePlayVariant: () => this.playVariant,
      freeZone: this.footPedalChannel === '17' ? false : undefined,
      inferBmsLNTypeWhenMissing: this.inferBmsLNTypeWhenMissing,
      keepCoveredNotes: this.keepCoveredNotes,
    };
  }
}

function resolveVolumeChanges(
  json: BeMusicJSON,
  sortedEvents: ReadonlyArray<BeMusicEvent>,
  timing: TimingResolver,
): ResolvedVolumeChange[] {
  // BMS charts, and NONSTOP charts stitched as bmson from BMS stages, carry 97 / 98 objects; bmson itself has none.
  const changes: ResolvedVolumeChange[] = [];
  for (const event of sortedEvents) {
    const channel = normalizeChannel(event.channel);
    if (!isBMSDynamicVolumeChangeChannel(channel)) {
      continue;
    }
    const gain = parseBMSDynamicVolumeGain(event.value);
    if (gain === undefined) {
      continue;
    }
    changes.push({
      seconds: timing.eventToSeconds(event),
      bus: isBmsBGMVolumeChangeChannel(channel) && !isBMSKeyVolumeChangeChannel(channel) ? 'bgm' : 'play',
      gain,
      event,
    });
  }
  return changes;
}

function resolveJudgeRank(
  json: BeMusicJSON,
  sortedEvents: ReadonlyArray<BeMusicEvent>,
  timing: TimingResolver,
  idBase: 36 | 62,
): ResolvedJudgeRank {
  const changes = collectExRankChanges(json, sortedEvents, idBase).map((change) => ({
    seconds: timing.eventToSeconds(change.event),
    exRankValue: change.exRankValue,
    event: change.event,
  }));
  return { ...resolveJudgeRankFacts(json), changes };
}

/**
 * The chart's own judge-rank values: `#RANK` (or the parsed rank) and `#DEFEXRANK` / bmson `judge_rank`, each only when
 * the chart has a finite one. Not part of the package API; {@link ResolvedChart.judgeRank} and the chart fingerprint
 * read them.
 */
export function resolveJudgeRankFacts(json: BeMusicJSON): { rank?: number; exRank?: number } {
  const facts: { rank?: number; exRank?: number } = {};
  const rank = json.metadata.rank;
  if (typeof rank === 'number' && Number.isFinite(rank)) {
    facts.rank = rank;
  }
  const exRank = json.sourceFormat === 'bmson' ? json.bmson.info.judgeRank : json.bms.defExRank;
  if (typeof exRank === 'number' && Number.isFinite(exRank)) {
    facts.exRank = exRank;
  }
  return facts;
}

/** An `#EXRANKxx` change (BMS channel `A0`) with a positive value; `raw` is the definition as written. */
export interface ExRankChange {
  readonly event: BeMusicEvent;
  readonly raw: string;
  readonly exRankValue: number;
}

/**
 * The `#EXRANKxx` changes of a BMS chart in chart order: `A0` objects whose `#EXRANKxx` reads as a positive number.
 * A bmson chart has them for KaleidBeat's `judge_rank_events`, on the same percentage as `info.judge_rank`. Not part of
 * the package API.
 */
export function collectExRankChanges(
  json: BeMusicJSON,
  sortedEvents: ReadonlyArray<BeMusicEvent>,
  idBase: 36 | 62,
): ExRankChange[] {
  const changes: ExRankChange[] = [];
  if (json.sourceFormat !== 'bms' && json.sourceFormat !== 'bmson') {
    return changes;
  }
  for (const event of sortedEvents) {
    if (normalizeChannel(event.channel) !== 'A0') {
      continue;
    }
    const raw = json.bms.exRank[normalizeObjectKey(event.value, idBase)];
    const parsed = Number.parseFloat(raw ?? '');
    if (raw === undefined || !Number.isFinite(parsed) || parsed <= 0) {
      continue;
    }
    changes.push({ event, raw, exRankValue: parsed });
  }
  return changes;
}

/**
 * The chart's TOTAL as authored: `#TOTAL` (absolute) or bmson `info.total` (a percentage of the ruleset's default),
 * with `value` only when it is finite. Not part of the package API; {@link ResolvedChart.total} and the chart
 * fingerprint read it.
 */
export function resolveTotalFacts(json: BeMusicJSON): ResolvedTotal {
  const value = json.metadata.total;
  const unit = json.bmson.info.totalUnit ?? (json.sourceFormat === 'bmson' ? 'percent' : 'absolute');
  return typeof value === 'number' && Number.isFinite(value) ? { value, unit } : { unit };
}
