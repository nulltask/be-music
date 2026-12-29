import {
  classifyExtensionChannel,
  createBeatResolver,
  isSampleTriggerChannel,
  parseBMDSoundDefinition,
  resolveChartPlayVariant,
} from '@be-music/chart-model';
import { BMSON_HEADER_FIELDS, BMSON_OBJECT_FIELDS } from '@be-music/chart-parser/core';
import {
  normalizeChannel,
  normalizeObjectKey,
  resolveBMSBase,
  type BeMusicEvent,
  type BeMusicJSON,
  type BeMusicMetadata,
  type BmsonEventExtensions,
  type BmsonExtensions,
  type BmsonInfoExtensions,
  type BMSExtensions,
  type BMSResources,
  type JSONFields,
  type LRXEventExtensions,
  type LRXExtensions,
} from '@be-music/chart-source';
import type { ChartExportDiagnostic, ChartExportDiagnosticHandler } from './diagnostics.ts';
import { areValuesEqual, isEmptyValue } from './equivalence.ts';

type LossCode = ChartExportDiagnostic['code'];

/** A field the output has to read back with; its loss is reported when the output does not. */
interface KeptField {
  readonly code: LossCode;
  /** What the report calls it. With `each`, the start of the name of each of its entries. */
  readonly name: string;
  readonly each?: true;
  /** What the output reads back in its place, where that is another field. */
  readonly readAs?: (output: BeMusicJSON) => unknown;
  /** What of the field the output has to have, where that is not its value. */
  readonly value?: (chart: BeMusicJSON) => unknown;
}

type FieldFate =
  | KeptField
  /** The output says the same in another form, and the conversion reports what of it does not fit. */
  | 'converted'
  /** Nothing the chart itself has, for the reason written next to it. */
  | 'internal';

/**
 * What an output format makes of every field of `Source`, the optional ones included. A field added to a chart type does
 * not compile until it is given a fate for each format, so an export does not lose it without a word.
 */
type FieldFates<Source, Nested = never> = {
  readonly [Key in keyof Source]-?: FieldFate | Nested;
};

/** The same for a field of the chart's events. A `KeptField` here is one the format cannot hold at all. */
interface LostEventField {
  readonly code: LossCode;
  readonly name: string;
  /** Whether the value says nothing the output does not have. */
  readonly isKept?: (value: unknown) => boolean;
}
type EventFieldFates<Source> = { readonly [Key in keyof Source]-?: LostEventField | 'converted' | 'internal' };

interface FormatFates {
  readonly metadata: FieldFates<BeMusicMetadata>;
  readonly resources: FieldFates<BMSResources>;
  readonly bms: FieldFates<BMSExtensions>;
  readonly bmson: FieldFates<Omit<BmsonExtensions, 'info'>>;
  readonly info: FieldFates<BmsonInfoExtensions>;
  readonly lrx: FieldFates<LRXExtensions>;
  readonly event: EventFieldFates<Omit<BeMusicEvent, 'bmson' | 'lrx'>>;
  readonly eventBmson: EventFieldFates<BmsonEventExtensions>;
  readonly eventLRX: EventFieldFates<LRXEventExtensions>;
}

const metadata = (name: string, readAs?: KeptField['readAs']): KeptField => ({
  code: 'metadata',
  name,
  ...(readAs === undefined ? {} : { readAs }),
});

const METADATA_FATES = {
  title: metadata('#TITLE'),
  subtitle: metadata('#SUBTITLE'),
  artist: metadata('#ARTIST'),
  genre: metadata('#GENRE'),
  comment: metadata('#COMMENT'),
  stageFile: metadata('#STAGEFILE'),
  titleImage: metadata('info.title_image'),
  backBMP: metadata('#BACKBMP'),
  banner: metadata('#BANNER'),
  playLevel: metadata('#PLAYLEVEL'),
  difficulty: metadata('#DIFFICULTY'),
  // `judge_rank` and `#DEFEXRANK`.
  rank: 'converted',
  total: 'converted',
  bpm: { code: 'bpm', name: '#BPM' },
  extras: { code: 'metadata', name: '#', each: true },
} as const satisfies FieldFates<BeMusicMetadata>;

/** What an LRX chart has and neither other format does. */
const LRX_FATES: FieldFates<LRXExtensions> = {
  // The lanes the notes are written to.
  laneType: 'converted',
  category: metadata('category'),
  level: metadata('lrslevel', (output) => output.metadata.playLevel),
  bmsLevel: metadata('bmslevel'),
  sequenceTitle: metadata('sequencetitle'),
  sequenceArtist: metadata('artist_sequence'),
  movieArtist: metadata('artist_movie'),
  minBPM: metadata('minbpm'),
  maxBPM: metadata('maxbpm'),
  baseBPM: metadata('basebpm'),
  startBPM: metadata('startbpm'),
  labelImage: metadata('labelimage'),
  phase: metadata('phase'),
  unlock: metadata('unlock'),
  songId: metadata('songid'),
  // Which file the BGA was read from.
  moviePath: 'internal',
  endTick: { code: 'object', name: 'the end-of-song note' },
  // The measures start at them.
  barTicks: 'converted',
  bga: { code: 'bga-extended', name: 'the placed and moving BGA' },
};

const playback = (name: string): LostEventField => ({ code: 'sound-playback', name });

const LRX_EVENT_FATES: EventFieldFates<LRXEventExtensions> = {
  length: 'converted',
  chain: playback('cn'),
  // Where the note's lane matters, the note is a chain or a hidden (`dmg="0"`) one.
  lane: playback('the lane of a background note'),
  keyVolume: playback('the keysound volume of a background note'),
  volume: playback('vol'),
  pan: playback('pan'),
  frequency: playback('frq'),
  attackMs: playback('atk'),
  releaseMs: playback('rls'),
  offsetMs: playback('ost'),
  lengthMs: playback('len'),
  // plugout plays nothing backwards, and does nothing with a recovery.
  reverse: 'internal',
  recover: 'internal',
  // A note with `dmg="0"` is on channel `01`.
  damage: 'converted',
};

const EVENT_FATES: EventFieldFates<Omit<BeMusicEvent, 'bmson' | 'lrx'>> = {
  measure: 'converted',
  channel: 'converted',
  position: 'converted',
  value: 'converted',
  // The number of the object's line.
  bmsLineOrder: 'internal',
  conditional: { code: 'control-flow', name: 'in a #CONDITIONAL branch' },
};

/** The stages of a course are stitched with these; no file has them. */
const stitched = (name: string): KeptField => ({ code: 'sound-playback', name });

const BMSON_OUTPUT_FATES: FormatFates = {
  metadata: METADATA_FATES,
  resources: {
    // The sounds an object plays. The others change nothing.
    wav: 'converted',
    // Refused: bmson has no volume.
    wavGain: 'converted',
    wavSourceFormat: stitched('the format each sound plays by'),
    wavSynthesis: stitched('the length of each synthesizer sound'),
    bmp: 'converted',
    bmpSourceFormat: { code: 'bga-layer-black-key', name: 'the format each image is drawn by' },
    // The changes and stops that use them.
    bpm: 'converted',
    stop: 'converted',
    text: { code: 'text', name: '#TEXT', each: true },
  },
  bms: {
    controlFlow: 'converted',
    conditionalBlocks: { code: 'control-flow', name: '#CONDITIONAL' },
    // Worked out from the blocks.
    conditionalReversals: 'internal',
    preview: metadata('#PREVIEW', (output) => output.bmson.info.previewMusic),
    // The long notes, with the length of each.
    lnType: 'converted',
    lnMode: 'converted',
    lnObjs: 'converted',
    cnObjs: 'converted',
    hcnObjs: 'converted',
    hlnObjs: 'converted',
    volWAV: { code: 'sound-playback', name: '#VOLWAV' },
    defExRank: 'converted',
    // The `A0` objects.
    exRank: 'converted',
    // With the BGA.
    argb: 'converted',
    exBMP: 'converted',
    bga: 'converted',
    swBGA: 'converted',
    poorBGA: 'converted',
    bgaOverflow: { code: 'bga-extended', name: '#BGAOVERFLOW' },
    // The lanes, by `mode_hint`; another play mode is reported.
    player: 'converted',
    channel26Role: 'converted',
    keyMode: 'converted',
    // How the ids of the file are written.
    base: 'internal',
    bmd: { code: 'sound-file', name: 'the synthesizer sounds of a .bmd chart', value: synthesizerSounds },
    soundFont: { code: 'sound-playback', name: '#SOUNDFONT' },
    pathWAV: { code: 'sound-file', name: '#PATH_WAV' },
    baseBPM: { code: 'speed', name: '#BASEBPM' },
    stp: 'converted',
    // The last of `options`.
    option: 'internal',
    options: { code: 'option', name: '#OPTION', value: optionDeclarations },
    changeOption: { code: 'option', name: '#CHANGEOPTION', each: true },
    // Where the `#OPTION` lines are kept.
    optionHeadersInControlFlow: 'internal',
    songText: { code: 'text', name: '#SONG', each: true },
    // The first of `wavCmds`.
    wavCmd: 'internal',
    wavCmds: { code: 'sound-playback', name: '#WAVCMD', value: wavCommands },
    exWAV: { code: 'sound-playback', name: '#EXWAV', each: true },
    // Which of the `#EXWAV` lines do nothing.
    exWAVOverridden: 'internal',
    // The changes that use them.
    scroll: 'converted',
    speed: 'converted',
    videoFile: metadata('#VIDEOFILE'),
    videoFPS: metadata('#VIDEOf/s'),
    videoDelay: metadata('#VIDEODLY'),
    videoColors: metadata('#VIDEOCOLORS'),
    movie: metadata('#MOVIE'),
    charFile: metadata('#CHARFILE'),
    midiFile: metadata('#MIDIFILE'),
    materials: metadata('#MATERIALS'),
    divideProp: metadata('#DIVIDEPROP'),
    // The encoding of the file that was read, and its bytes.
    charset: 'internal',
    wavNameBytePrefixes: 'internal',
    loadingFile: metadata('#LOADINGFILE'),
    readyFile: metadata('#READYFILE'),
    decideFile: metadata('#DECIDEFILE'),
    playStopFile: metadata('#PLAYSTOPFILE'),
    resultFile: metadata('#RESULTFILE'),
    resultClearFile: metadata('#RESULTCLEARFILE'),
    resultFailFile: metadata('#RESULTFAILFILE'),
    resultFirstFile: metadata('#RESULTFIRSTFILE'),
    songSoundMode: metadata('#SONGSOUNDMODE'),
    displayBPM: metadata('#DISPLAYBPM'),
    targetHash: metadata('#TARGETHASH'),
  },
  bmson: {
    extraFields: {
      code: 'unknown-field',
      name: '',
      each: true,
      // `y` moves with the resolution, so the names are what counts.
      value: ({ bmson }) => namesOf(bmson.extraFields),
      readAs: ({ bmson }) => namesOf(bmson.extraFields),
    },
    // Kept with the channel, line and image each belongs to, whose key or pulse may change.
    channelExtraFields: 'converted',
    lineExtraFields: 'converted',
    bga: 'converted',
    // Which list a channel goes back to.
    channelKinds: 'internal',
    // Of the format, not of the chart.
    version: 'internal',
    barlinesSuppressed: { code: 'bar-lines', name: 'lines: []' },
    // `conditional_blocks`, one of the unknown fields.
    conditional: 'converted',
  },
  info: {
    extraFields: { code: 'unknown-field', name: 'info.', each: true },
    title: metadata('info.title'),
    subtitle: metadata('info.subtitle'),
    artist: metadata('info.artist'),
    genre: metadata('info.genre'),
    subartists: metadata('info.subartists'),
    chartName: metadata('info.chart_name'),
    level: metadata('info.level'),
    initBPM: { code: 'bpm', name: 'info.init_bpm' },
    // The grid of the output.
    resolution: 'internal',
    modeHint: { code: 'play-mode', name: 'info.mode_hint' },
    judgeRank: { code: 'exrank', name: 'info.judge_rank' },
    total: 'converted',
    totalUnit: 'converted',
    lnType: { code: 'long-note-mode', name: 'info.ln_type' },
    backImage: metadata('info.back_image'),
    eyecatchImage: metadata('info.eyecatch_image'),
    titleImage: metadata('info.title_image'),
    bannerImage: metadata('info.banner_image'),
    previewMusic: metadata('info.preview_music'),
  },
  lrx: LRX_FATES,
  event: EVENT_FATES,
  eventBmson: {
    sampleOffsetSeconds: playback('a slice of a sound'),
    sampleDurationSeconds: playback('the length of a slice'),
    up: 'converted',
    l: 'converted',
    c: 'converted',
    t: 'converted',
    damage: 'converted',
    // With the potion objects.
    recovery: 'converted',
    // `conditional_blocks`, one of the unknown fields.
    conditional: 'converted',
    freeZoneSound: 'converted',
    extraFields: 'converted',
  },
  eventLRX: LRX_EVENT_FATES,
};

const BMS_OUTPUT_FATES: FormatFates = {
  metadata: METADATA_FATES,
  resources: {
    wav: { code: 'sound-file', name: '#WAV', each: true },
    // `#WAVCMD` lines, or refused.
    wavGain: 'converted',
    wavSourceFormat: stitched('the format each sound plays by'),
    wavSynthesis: stitched('the length of each synthesizer sound'),
    bmp: { code: 'bga-extended', name: '#BMP', each: true },
    bmpSourceFormat: { code: 'bga-layer-black-key', name: 'the format each image is drawn by' },
    bpm: { code: 'bpm', name: '#BPM', each: true },
    // Rounded.
    stop: 'converted',
    text: { code: 'text', name: '#TEXT', each: true },
  },
  bms: {
    // Written with the lines a later one replaces left out.
    controlFlow: 'converted',
    conditionalBlocks: { code: 'control-flow', name: '#CONDITIONAL' },
    conditionalReversals: 'internal',
    preview: metadata('#PREVIEW'),
    lnType: { code: 'long-note-mode', name: '#LNTYPE' },
    lnMode: { code: 'long-note-mode', name: '#LNMODE' },
    lnObjs: { code: 'long-note-mode', name: '#LNOBJ' },
    cnObjs: { code: 'long-note-mode', name: '#CNOBJ' },
    hcnObjs: { code: 'long-note-mode', name: '#HCNOBJ' },
    hlnObjs: { code: 'long-note-mode', name: '#HLNOBJ' },
    volWAV: { code: 'sound-playback', name: '#VOLWAV' },
    defExRank: { code: 'exrank', name: '#DEFEXRANK' },
    exRank: { code: 'exrank', name: '#EXRANK', each: true },
    argb: { code: 'bga-extended', name: '#ARGB', each: true },
    exBMP: { code: 'bga-extended', name: '#EXBMP', each: true },
    bga: { code: 'bga-extended', name: '#BGA', each: true },
    swBGA: { code: 'bga-extended', name: '#SWBGA', each: true },
    poorBGA: { code: 'bga-poor-mode', name: '#POORBGA' },
    bgaOverflow: { code: 'bga-extended', name: '#BGAOVERFLOW' },
    player: { code: 'play-mode', name: '#PLAYER' },
    channel26Role: 'converted',
    keyMode: { code: 'play-mode', name: '#4K / #6K / #8K' },
    base: 'internal',
    // How the file has to be named.
    bmd: 'internal',
    soundFont: { code: 'sound-playback', name: '#SOUNDFONT' },
    pathWAV: { code: 'sound-file', name: '#PATH_WAV' },
    baseBPM: { code: 'speed', name: '#BASEBPM' },
    stp: { code: 'stp', name: '#STP' },
    option: 'internal',
    options: { code: 'option', name: '#OPTION', value: optionDeclarations, readAs: optionDeclarations },
    changeOption: { code: 'option', name: '#CHANGEOPTION', each: true },
    optionHeadersInControlFlow: 'internal',
    songText: { code: 'text', name: '#SONG', each: true },
    wavCmd: 'internal',
    wavCmds: { code: 'sound-playback', name: '#WAVCMD', value: wavCommands, readAs: wavCommands },
    exWAV: { code: 'sound-playback', name: '#EXWAV', each: true },
    exWAVOverridden: 'internal',
    scroll: { code: 'speed', name: '#SCROLL', each: true },
    speed: { code: 'speed', name: '#SPEED', each: true },
    videoFile: metadata('#VIDEOFILE'),
    videoFPS: metadata('#VIDEOf/s'),
    videoDelay: metadata('#VIDEODLY'),
    videoColors: metadata('#VIDEOCOLORS'),
    movie: metadata('#MOVIE'),
    charFile: metadata('#CHARFILE'),
    midiFile: metadata('#MIDIFILE'),
    materials: metadata('#MATERIALS'),
    divideProp: metadata('#DIVIDEPROP'),
    charset: 'internal',
    wavNameBytePrefixes: 'internal',
    loadingFile: metadata('#LOADINGFILE'),
    readyFile: metadata('#READYFILE'),
    decideFile: metadata('#DECIDEFILE'),
    playStopFile: metadata('#PLAYSTOPFILE'),
    resultFile: metadata('#RESULTFILE'),
    resultClearFile: metadata('#RESULTCLEARFILE'),
    resultFailFile: metadata('#RESULTFAILFILE'),
    resultFirstFile: metadata('#RESULTFIRSTFILE'),
    songSoundMode: metadata('#SONGSOUNDMODE'),
    displayBPM: metadata('#DISPLAYBPM'),
    targetHash: metadata('#TARGETHASH'),
  },
  bmson: {
    // Those the parser reads as headers and objects are written as such.
    extraFields: { code: 'unknown-field', name: '', each: true, value: unreadFields },
    channelExtraFields: 'converted',
    lineExtraFields: 'converted',
    // The images and cues; its unknown fields are among those above.
    bga: 'converted',
    channelKinds: 'internal',
    version: 'internal',
    barlinesSuppressed: { code: 'bar-lines', name: 'lines: []' },
    conditional: { code: 'control-flow', name: 'conditional_blocks' },
  },
  info: {
    // Among the unknown fields of the document above.
    extraFields: 'converted',
    title: metadata('info.title', (output) => output.metadata.title),
    subtitle: metadata('info.subtitle', (output) => output.metadata.subtitle),
    artist: metadata('info.artist', (output) => output.metadata.artist),
    genre: metadata('info.genre', (output) => output.metadata.genre),
    subartists: metadata('info.subartists'),
    chartName: metadata('info.chart_name'),
    level: metadata('info.level', (output) => output.metadata.playLevel),
    initBPM: { code: 'bpm', name: 'info.init_bpm', readAs: (output) => output.metadata.bpm },
    resolution: 'internal',
    // The lanes the notes are written to; another play mode is reported.
    modeHint: 'converted',
    judgeRank: { code: 'exrank', name: 'info.judge_rank', readAs: (output) => output.bms.defExRank },
    total: 'converted',
    totalUnit: 'converted',
    // `#LNMODE`, or what the types of all long notes agree on.
    lnType: 'converted',
    backImage: metadata('info.back_image', (output) => output.metadata.backBMP),
    eyecatchImage: metadata('info.eyecatch_image', (output) => output.metadata.stageFile),
    titleImage: metadata('info.title_image'),
    bannerImage: metadata('info.banner_image', (output) => output.metadata.banner),
    previewMusic: metadata('info.preview_music', (output) => output.bms.preview),
  },
  lrx: LRX_FATES,
  event: EVENT_FATES,
  eventBmson: {
    sampleOffsetSeconds: playback('a slice of a sound'),
    sampleDurationSeconds: playback('the length of a slice'),
    // Reported as they are left out.
    up: 'converted',
    c: 'converted',
    l: 'converted',
    t: 'converted',
    damage: 'converted',
    recovery: { code: 'potion', name: 'a recovery that is not a whole number', isKept: Number.isInteger },
    // The branch of `conditional_blocks` that plays by default.
    conditional: 'converted',
    freeZoneSound: 'converted',
    // Among the unknown fields of the document above.
    extraFields: 'converted',
  },
  eventLRX: LRX_EVENT_FATES,
};

/** What a chart loses with what the output leaves out, by the code of the report. */
const EFFECTS: Partial<Record<LossCode, string>> = {
  'control-flow': 'Only the lines outside the branches are written, or those of the default branch.',
  'play-mode': 'The output plays with other keys, and a note without one only sounds.',
  potion: 'The potions restore no gauge, or not as much as they did.',
  option: 'The output plays without the options the chart sets.',
  'free-zone': 'The output has no judged FREE ZONE, so it has fewer notes.',
  exrank: 'The judgment rank stays at the one of the whole chart.',
  bpm: 'The output plays at another speed.',
  speed: 'The scroll speed does not change with them.',
  'sound-file': 'The output does not find these sounds.',
  'sound-playback': 'The sounds play without them.',
  text: 'The output shows no text during the play.',
  'bar-lines': 'The output has a bar line at the start of every measure and no other.',
  object: 'None of them is judged.',
  metadata: 'Nothing changes in the play.',
  'unknown-field': 'Be-Music does not read them.',
};

/**
 * The channels whose objects the conversion to bmson writes in another form or reports as it does: the measure length,
 * BPM, STOP and SCROLL, and the BGA.
 */
const CONVERTED_CHANNELS: ReadonlySet<string> = new Set(
  '02 03 08 09 SC 04 06 07 0A 0B 0C 0D 0E A1 A2 A3 A4 A5'.split(' '),
);

/** What the objects of a channel are that bmson has no field for, or `undefined` for a channel it has one for. */
function lossOfChannel(channel: string): { code: LossCode; name: string } | undefined {
  if (CONVERTED_CHANNELS.has(channel) || isSampleTriggerChannel(channel)) return undefined;
  switch (channel) {
    case 'SP':
      return { code: 'speed', name: 'SPEED change(s)' };
    case 'A0':
      return { code: 'exrank', name: '#EXRANK change(s)' };
    case 'A6':
      return { code: 'option', name: 'option change(s)' };
    case '97':
    case '98':
      return { code: 'sound-playback', name: 'volume change(s)' };
    case '99':
      return { code: 'text', name: 'text(s)' };
  }
  const kind = classifyExtensionChannel(channel)?.kind;
  if (kind === 'potion') return { code: 'potion', name: 'potion(s)' };
  if (kind === 'barline') return { code: 'bar-lines', name: 'bar line(s)' };
  if (kind === undefined) return { code: 'object', name: 'object(s) no player reads' };
  return kind.startsWith('dummy')
    ? { code: 'object', name: 'dummy object(s)' }
    : { code: 'free-zone', name: 'judged FREE ZONE object(s)' };
}

export interface WrittenChart {
  readonly format: 'BMS' | 'bmson';
  /** The chart that was written, and the chart its output reads back as. */
  readonly source: BeMusicJSON;
  readonly output: BeMusicJSON;
  /** How many notes of a bmson output are on a lane. One the `mode_hint` has no key for reads back as background sound. */
  readonly laneNotes?: number;
}

/**
 * Reports everything of the source the output does not read back with, one report for each code, apart from what the
 * conversion has reported itself. The output is compared rather than trusted, so a value the writer changes (a line break
 * in a title) or takes from elsewhere (a bmson field that says something else) is reported like one it leaves out.
 */
export function reportLosses(written: WrittenChart, report: ChartExportDiagnosticHandler): void {
  const { format, source, output } = written;
  const lost = new Map<LossCode, Set<string>>();
  const add = (code: LossCode, ...names: string[]): void => {
    if (names.length > 0) lost.set(code, new Set([...(lost.get(code) ?? []), ...names]));
  };
  const fates = format === 'BMS' ? BMS_OUTPUT_FATES : BMSON_OUTPUT_FATES;

  if (format === 'bmson') {
    if (source.bms.controlFlow.some((entry) => entry.kind === 'directive'))
      add('control-flow', controlFlowName(source));
    for (const { code, name } of countLostObjects(written)) add(code, name);
    const unkeyed = (written.laneNotes ?? 0) - countLaneNotes(output);
    if (unkeyed > 0)
      add('play-mode', `${unkeyed} note(s) on lanes mode_hint ${output.bmson.info.modeHint} has no key for`);
  }
  const compare = <Source extends object>(
    fields: FieldFates<Source>,
    from: Source | undefined,
    to: Source | undefined,
  ): void => {
    for (const key of Object.keys(fields) as Array<keyof Source>) {
      const fate = fields[key];
      if (typeof fate === 'string') continue;
      const value = fate.value === undefined ? from?.[key] : fate.value(source);
      const kept = fate.readAs === undefined ? to?.[key] : fate.readAs(output);
      if (fate.each !== undefined) add(fate.code, ...lostEntries(value, kept).map((entry) => `${fate.name}${entry}`));
      else if (!isKept(value, kept)) add(fate.code, fate.name);
    }
  };
  compare(fates.metadata, source.metadata, output.metadata);
  compare(fates.resources, source.resources, output.resources);
  compare(fates.bms, source.bms, output.bms);
  compare<Omit<BmsonExtensions, 'info'>>(fates.bmson, source.bmson, output.bmson);
  compare(fates.info, source.bmson.info, output.bmson.info);
  compare(fates.lrx, source.lrx, output.lrx);
  for (const { code, name } of countLostEventFields(source.events, fates)) add(code, name);

  const mode = resolveChartPlayVariant(source);
  const writtenMode = resolveChartPlayVariant(output);
  if (mode !== writtenMode) add('play-mode', `the play mode (${mode} becomes ${writtenMode})`);

  for (const [code, names] of lost) {
    report({
      code,
      message:
        `${[...names].join(', ')}: ${format} cannot hold this as the chart has it, so the output leaves it out or changes it. ${EFFECTS[code] ?? ''}`.trimEnd(),
    });
  }
}

/** Whether the output says what the source does. A number may be written as text, and an empty text is none. */
function isKept(value: unknown, kept: unknown): boolean {
  if (value === '' || isEmptyValue(value) || areValuesEqual(value, kept)) return true;
  return isNumeric(value) && isNumeric(kept) && Number(value) === Number(kept);
}

function isNumeric(value: unknown): value is number | string {
  return typeof value === 'number' || (typeof value === 'string' && value.trim() !== '');
}

/** The entries of a table, or the names of a list, the output does not have as the source does. */
function lostEntries(value: unknown, kept: unknown): string[] {
  if (Array.isArray(value)) {
    const names = new Set<unknown>(Array.isArray(kept) ? kept : []);
    return value.filter((name) => !names.has(name));
  }
  const table = (kept ?? {}) as Readonly<Record<string, unknown>>;
  return Object.entries((value ?? {}) as Readonly<Record<string, unknown>>)
    .filter(([key, entry]) => !isKept(entry, table[key]))
    .map(([key]) => key);
}

function countLostEventFields(
  events: readonly BeMusicEvent[],
  { event: eventFates, eventBmson, eventLRX }: FormatFates,
): Array<{ code: LossCode; name: string }> {
  const counts = new Map<LostEventField, number>();
  const count = <Source extends object>(fields: EventFieldFates<Source>, values: Source | undefined): void => {
    if (values === undefined) return;
    for (const key of Object.keys(values) as Array<keyof Source>) {
      const fate = fields[key] as EventFieldFates<Source>[keyof Source] | undefined;
      const value = values[key];
      if (fate === undefined || typeof fate === 'string' || value === undefined || fate.isKept?.(value) === true)
        continue;
      counts.set(fate, (counts.get(fate) ?? 0) + 1);
    }
  };
  for (const event of events) {
    count<Omit<BeMusicEvent, 'bmson' | 'lrx'>>(eventFates, event);
    count(eventBmson, event.bmson);
    count(eventLRX, event.lrx);
  }
  return [...counts].map(([{ code, name }, total]) => ({ code, name: `${name} (${total} object(s))` }));
}

/** The objects of the source that bmson has no field for and that the output does not have, by the channels they are on. */
function countLostObjects({ source, output }: WrittenChart): Array<{ code: LossCode; name: string }> {
  const resolution = output.bmson.info.resolution ?? 240;
  const objectsOf = (chart: BeMusicJSON): Array<{ channel: string; identity: string }> => {
    const { eventToBeat } = createBeatResolver(chart);
    const base = resolveBMSBase(chart);
    return chart.events.flatMap((event) => {
      const channel = normalizeChannel(event.channel);
      if (lossOfChannel(channel) === undefined) return [];
      const pulse = Math.round(eventToBeat(event) * resolution);
      return [{ channel, identity: `${channel}:${pulse}:${String(meaningOf(chart, event, channel, base))}` }];
    });
  };
  const kept = new Map<string, number>();
  for (const { identity } of objectsOf(output)) kept.set(identity, (kept.get(identity) ?? 0) + 1);
  const lost = new Map<string, { code: LossCode; count: number; channels: Set<string> }>();
  for (const { channel, identity } of objectsOf(source)) {
    const left = kept.get(identity) ?? 0;
    if (left > 0) {
      kept.set(identity, left - 1);
      continue;
    }
    const { code, name } = lossOfChannel(channel)!;
    const entry = lost.get(name) ?? { code, count: 0, channels: new Set() };
    entry.count += 1;
    entry.channels.add(channel);
    lost.set(name, entry);
  }
  return [...lost].map(([name, { code, count, channels }]) => ({
    code,
    name: `${count} ${name} (channel ${[...channels].sort().join(', ')})`,
  }));
}

/** The notes, hidden notes and mines of a bmson chart. */
function countLaneNotes({ events }: BeMusicJSON): number {
  return events.filter(({ channel }) => isSampleTriggerChannel(channel) && normalizeChannel(channel) !== '01').length;
}

/** What an object of a channel bmson has no field for says: the definition it names, or its value. */
function meaningOf(chart: BeMusicJSON, event: BeMusicEvent, channel: string, base: 36 | 62): unknown {
  const key = normalizeObjectKey(event.value, base, chart.sourceFormat === 'bmson');
  if (channel === '99') return chart.resources.text[key] ?? chart.bms.songText[key];
  if (channel === 'A0') return Number(chart.bms.exRank[key]);
  if (channel === 'SP') return chart.bms.speed[key];
  return event.bmson?.recovery ?? key;
}

function controlFlowName(source: BeMusicJSON): string {
  const commands = new Set(
    source.bms.controlFlow.flatMap((entry) =>
      entry.kind === 'directive' && /^(?:SET)?(?:RANDOM|SWITCH)$|^CONDITIONAL$/u.test(entry.command)
        ? [`#${entry.command}`]
        : [],
    ),
  );
  return `${[...commands].join(' / ')} branches`;
}

function optionDeclarations({ bms }: BeMusicJSON): string[] {
  return (bms.options ?? [bms.option ?? '']).filter((declaration) => declaration.length > 0);
}

function wavCommands({ bms }: BeMusicJSON): string[] {
  const lines = (bms.wavCmds?.length ?? 0) > 0 ? bms.wavCmds : [bms.wavCmd ?? ''];
  return lines.filter((line) => line.length > 0);
}

/** The `#WAVxx` values of a `.bmd` chart that define a sound rather than name a file. */
function synthesizerSounds({ bms, resources }: BeMusicJSON): string[] {
  if (bms.bmd !== true) return [];
  return Object.values(resources.wav).filter((value) => parseBMDSoundDefinition(value) !== undefined);
}

function namesOf(fields: JSONFields | undefined): string[] {
  return Object.keys(fields ?? {});
}

/** The names of the bmson fields the parser keeps without reading them, each with the part of the document it is in. */
function unreadFields(chart: BeMusicJSON): string[] {
  const { bmson, events } = chart;
  const names = new Set<string>();
  const add = (place: string, fields: JSONFields | undefined, read: readonly string[] = []): void => {
    for (const name of namesOf(fields)) if (!read.includes(name)) names.add(`${place}${name}`);
  };
  add('', bmson.extraFields, [...BMSON_OBJECT_FIELDS, 'conditional_blocks']);
  add('info.', bmson.info.extraFields, BMSON_HEADER_FIELDS.info);
  add('bga.', bmson.bga.extraFields, BMSON_HEADER_FIELDS.bga);
  for (const entry of bmson.bga.header) add('bga.bga_header[].', entry.extraFields);
  for (const entry of [...bmson.bga.events, ...bmson.bga.layerEvents, ...bmson.bga.poorEvents])
    add('bga.events[].', entry.extraFields);
  for (const fields of Object.values(bmson.channelExtraFields ?? {})) add('channels[].', fields);
  for (const fields of Object.values(bmson.lineExtraFields ?? {})) add('lines[].', fields);
  for (const event of events) add('notes[].', event.bmson?.extraFields);
  return [...names];
}
