import type { ResolvedChart, ResolvedNote, ResolvedNoteKind } from '@be-music/chart-model';
import type {
  BeMusicJSON,
  BeMusicMetadata,
  BmsonExtensions,
  BmsonInfoExtensions,
  BMSExtensions,
  BMSResources,
  PreparedChart,
} from '@be-music/chart-source';

/**
 * What a stitched NONSTOP chart does with one field of its stages' charts:
 *
 * - `first`: takes the first stage's value;
 * - `first image`: takes the first stage's image, by the path the host gives it;
 * - `stitched`: the stitch writes the field from every stage, or gives it a value of its own;
 * - `per stage`: leaves the field empty, and the stitch map or the stitched objects say what each stage has;
 * - `left out`: leaves the field empty, for the reason written next to it.
 */
type StitchedField<Value> =
  | 'first'
  | (string extends NonNullable<Value> ? 'first image' : never)
  | 'stitched'
  | (undefined extends Value ? 'per stage' | 'left out' : Value extends object ? 'per stage' | 'left out' : never);

/**
 * A decision for every field of `Source`, the optional ones included. A field added to a chart type does not compile
 * until it is given one here, so a course does not lose what its stages declare without anyone having decided so.
 */
export type StitchedFields<Source> = { readonly [Key in keyof Source]-?: StitchedField<Source[Key]> };

export const STITCHED_CHART_FIELDS: StitchedFields<BeMusicJSON> = {
  format: 'stitched',
  sourceFormat: 'stitched',
  // They are about the stages' files, which the host has read already.
  diagnostics: 'left out',
  idBase: 'stitched',
  metadata: 'stitched',
  resources: 'stitched',
  measures: 'stitched',
  events: 'stitched',
  bms: 'stitched',
  bmson: 'stitched',
  lrx: 'stitched',
  // No file has the stitched chart's text.
  preservation: 'left out',
  // Nor is it edited.
  editor: 'left out',
  prepared: 'stitched',
};

export const STITCHED_METADATA_FIELDS: StitchedFields<BeMusicMetadata> = {
  // The course's name; each stage's song is `songInfo` on the map.
  title: 'stitched',
  subtitle: 'per stage',
  artist: 'per stage',
  genre: 'per stage',
  // Only the select screen shows it, and there the entry is the course.
  comment: 'left out',
  // The decide and play screens open with the first stage's images and level; the map has the later stages'.
  stageFile: 'first image',
  titleImage: 'first image',
  backBMP: 'first image',
  banner: 'first image',
  playLevel: 'first',
  difficulty: 'first',
  // Only the select screen plays it, and there the entry is the course.
  preview: 'left out',
  // With its unit. The later stages' ranks are `stageRanks` on the map, and so is the first stage's in bmson output.
  rank: 'first',
  // The last stage's that declares one.
  total: 'stitched',
  // In BMS output, when every long note has the same mode of its stage. LN MODE decides the notes whose stage names none.
  lnMode: 'stitched',
  bpm: 'stitched',
  extras: 'left out',
};

export const STITCHED_RESOURCE_FIELDS: StitchedFields<BMSResources> = {
  wav: 'stitched',
  bmp: 'stitched',
  bpm: 'stitched',
  stop: 'stitched',
  scroll: 'stitched',
  speed: 'stitched',
  // `stageRanks` on the map.
  exRank: 'per stage',
  // `chartText` on the map.
  text: 'per stage',
};

export const STITCHED_BMS_FIELDS: StitchedFields<BMSExtensions> = {
  // Each stage is stitched with its branches settled, a `#CONDITIONAL` block with the branch it starts with.
  controlFlow: 'left out',
  optionHeadersInControlFlow: 'left out',
  // Only the select screen shows it, and there the entry is the course.
  displayBPM: 'left out',
  // Every long note is written out as a pair of its own, or with its own mode in bmson output.
  lnType: 'left out',
  lnObjs: 'left out',
  cnObjs: 'left out',
  hcnObjs: 'left out',
  hlnObjs: 'left out',
  // Part of each slot's gain (`prepared.wavGain`).
  volWAV: 'stitched',
  defExRank: 'stitched',
  argb: 'stitched',
  // The channels of all stages together decide the layout.
  player: 'left out',
  // `generic-Nkeys` in bmson output.
  keyMode: 'stitched',
  // Part of the paths the host gives.
  pathWAV: 'stitched',
  // The course scrolls by time, at one BPM.
  baseBPM: 'left out',
  stp: 'stitched',
  // `chartOptions` on the map.
  options: 'per stage',
  changeOption: 'per stage',
  // `chartText` on the map.
  songText: 'per stage',
  wavCmds: 'stitched',
  exWAV: 'stitched',
  exWAVOverridden: 'stitched',
  exBMP: 'stitched',
  bga: 'stitched',
  // `poorBGAMode` and `keyBoundBGA` on the map.
  poorBGA: 'per stage',
  swBGA: 'per stage',
  // What makes a `.bmd` stage one is in the objects by now: its synthesizer sounds (`wavSynthesis`) and mine damage.
  bmd: 'stitched',
  soundFont: 'stitched',
  // The play loads once, before the first stage.
  loadingFile: 'first image',
  readyFile: 'first image',
  // The decide and result screens are the course's, and sound the theme's.
  decideFile: 'left out',
  playStopFile: 'left out',
  resultFile: 'left out',
  resultClearFile: 'left out',
  resultFailFile: 'left out',
  resultFirstFile: 'left out',
  songSoundMode: 'left out',
  // A character is a folder of files, and the stitch hands the host single ones.
  charFile: 'left out',
  // One play has one overflow rule: the host decides it from the images.
  bgaOverflow: 'left out',
  // Each stage plays its own (`NonstopStitchStage.midiFile`).
  midiFile: 'per stage',
  // Each stage plays its own (`NonstopStitchStage.videoFile`).
  videoFile: 'per stage',
  videoFPS: 'per stage',
  videoDelay: 'per stage',
  videoColors: 'per stage',
  movie: 'per stage',
  // Nothing in a play reads these.
  materials: 'left out',
  divideProp: 'left out',
  charset: 'left out',
  // LR2 EXTRA, which groups sounds by them, is no option of a course.
  wavLines: 'left out',
  wavNameBytePrefixes: 'left out',
  targetHash: 'left out',
};

export const STITCHED_PREPARED_FIELDS: StitchedFields<PreparedChart> = {
  wavGain: 'stitched',
  wavSourceFormat: 'stitched',
  wavSynthesis: 'stitched',
  bmpSourceFormat: 'stitched',
  channel26Role: 'stitched',
  // As `controlFlow`.
  conditionalBlocks: 'left out',
  conditionalReversals: 'left out',
};

export const STITCHED_BMSON_FIELDS: StitchedFields<BmsonExtensions> = {
  extraFields: 'left out',
  channelExtraFields: 'left out',
  channelKinds: 'left out',
  lineExtraFields: 'left out',
  version: 'left out',
  info: 'stitched',
  // `bmsonBGA` on the map, and the BGA objects.
  bga: 'per stage',
  // The course has bar lines wherever a stage has measures.
  barLines: 'left out',
  // As `controlFlow`.
  conditional: 'left out',
};

export const STITCHED_BMSON_INFO_FIELDS: StitchedFields<BmsonInfoExtensions> = {
  extraFields: 'left out',
  // As the artist and the subtitle: each stage's song is `songInfo` on the map.
  subartists: 'left out',
  chartName: 'left out',
  resolution: 'stitched',
  modeHint: 'stitched',
};

/** The fields of {@link ResolvedChart} that are lists of notes. */
export type ResolvedNoteList = {
  [Key in keyof ResolvedChart]-?: ResolvedChart[Key] extends readonly ResolvedNote[] ? Key : never;
}[keyof ResolvedChart];

/**
 * What the stitched chart has of one field of its stages' resolved charts, once it is resolved itself:
 *
 * - `note by note`: a list with the notes of every stage's own ({@link STITCHED_NOTE_FIELDS});
 * - `carried`: what every stage has, as objects of the stitched chart;
 * - `made again`: what resolving the stitched chart gives;
 * - `per stage`: the course says elsewhere what each stage has;
 * - `left out`: nothing, for the reason written next to it.
 */
type StitchedResolvedField = 'carried' | 'made again' | 'per stage' | 'left out';

/**
 * A decision for every field of the charts the stages are stitched from ({@link ResolvedChart}). A field added there
 * does not compile until it is given one here. `stitched-notes.test.ts` holds the lists of notes to it.
 */
export const STITCHED_RESOLVED_FIELDS: {
  readonly [Key in keyof ResolvedChart]-?:
    | StitchedResolvedField
    | (Key extends ResolvedNoteList ? 'note by note' : never);
} = {
  // `STITCHED_CHART_FIELDS` says what it takes of the stages' sources.
  source: 'made again',
  sourceFormat: 'made again',
  // They are about the stages' files, which the host has read already.
  diagnostics: 'left out',
  // `PreparedNonstopCourse.stageDraws`.
  randomDraws: 'per stage',
  // A stage is stitched with its control flow resolved.
  hasUnresolvedControlFlow: 'left out',
  idBase: 'made again',
  // Channel 26: in bmson output by `channel26Role`. A 17 is a pedal by the path of its chart, which is lost.
  footPedalChannel: 'carried',
  // The layout that holds the notes of every stage.
  playVariant: 'made again',
  layouts: 'made again',
  // Each long note has the mode of its stage: `lnMode` of `STITCHED_NOTE_FIELDS`.
  lnMode: 'made again',
  // The long notes of a stage are resolved already.
  inferBmsLNTypeWhenMissing: 'left out',
  // The grid of 150 BPM, with the STOPs `placeStageStopsAndBarLines` places. `map.tempo` has the stages' own BPMs.
  beatResolver: 'made again',
  timing: 'made again',
  // `placeStageRules`.
  reversal: 'carried',
  sortedEvents: 'made again',
  // `addStageObjects`, or `addLRXStageObjects` in a course of LRX charts.
  notes: 'note by note',
  // Background sounds in the course, by `addStageObjects`.
  shadowedNotes: 'carried',
  coveredBmsonEvents: 'carried',
  // `addStageObjects`.
  mines: 'note by note',
  invisibleNotes: 'note by note',
  // `placeStageExtensionNotes`.
  potions: 'note by note',
  dummyNotes: 'note by note',
  // `addStageObjects`, each with the part of its file it plays.
  sampleTriggers: 'carried',
  // `placeNonstopVolumeChanges`.
  volumeChanges: 'carried',
  // `addStageObjects`.
  bga: 'carried',
  // `placeStageRules`.
  scroll: 'carried',
  speed: 'carried',
  // The course has one wherever a stage has a measure (`placeStageStopsAndBarLines`), whatever lines its chart draws.
  barLines: 'left out',
  barLinesSuppressed: 'left out',
  // `map.stageRanks`. The course opens with the first stage's.
  judgeRank: 'per stage',
  // `writeStitchedMetadata`: the last stage's that declares one.
  total: 'carried',
  lastNoteSeconds: 'made again',
};

/** The lists the notes of each kind are in. A new kind does not compile until it is given one here. */
export const STITCHED_NOTE_KINDS: Readonly<Record<ResolvedNoteKind, readonly ResolvedNoteList[]>> = {
  tap: ['notes', 'dummyNotes'],
  ln: ['notes', 'dummyNotes'],
  mine: ['mines', 'dummyNotes'],
  potion: ['potions', 'dummyNotes'],
  invisible: ['invisibleNotes'],
};

/**
 * What a note of the stitched chart has of one field of the stage's note it stands for: the same (`carried`), what
 * resolving the stitched chart gives (`made again`), or nothing, for the reason written next to it (`left out`).
 *
 * A field added to {@link ResolvedNote} does not compile until it is given one here, and `stitched-notes.test.ts`
 * compares those that are carried.
 */
export const STITCHED_NOTE_FIELDS: {
  readonly [Key in keyof ResolvedNote]-?: 'carried' | 'made again' | 'left out';
} = {
  // The channel family of the object, or the length of a bmson one.
  kind: 'carried',
  channel: 'carried',
  // `layOnGrid`, from the seconds.
  beat: 'made again',
  endBeat: 'made again',
  // On the clock of the course.
  seconds: 'carried',
  endSeconds: 'carried',
  // `writeLongNoteModes`.
  lnMode: 'carried',
  // Nobody judges such a note, and its fixed beat would last another time in the course: the note itself is left out.
  freeZone: 'left out',
  // `SG` / `SI` objects (`claimStageZones`).
  judgedZone: 'carried',
  // The course does not have the note a FREE ZONE took the place of.
  replacedUntilBeat: 'left out',
  // By its place in a zone.
  zoneInner: 'carried',
  // Another key, for the same sound.
  sampleKey: 'carried',
  // The value of the object, and in bmson output the exact number.
  damage: 'carried',
  recovery: 'carried',
  // `placeStageExtensionNotes`.
  dummy: 'carried',
  // Another object, which plays the same.
  event: 'carried',
  soundEvents: 'carried',
  endSoundEvent: 'carried',
  chainSounds: 'carried',
};

/** The fields a table takes from the first stage, listed once: a table has some dozen others. */
const CARRIED_FIELDS = new WeakMap<object, readonly (readonly [key: string, image: boolean])[]>();

function carriedFieldsOf(
  rules: Readonly<Record<string, unknown>>,
): readonly (readonly [key: string, image: boolean])[] {
  let fields = CARRIED_FIELDS.get(rules);
  if (fields === undefined) {
    fields = Object.keys(rules)
      .filter((key) => rules[key] === 'first' || rules[key] === 'first image')
      .map((key) => [key, rules[key] === 'first image'] as const);
    CARRIED_FIELDS.set(rules, fields);
  }
  return fields;
}

/**
 * Copies the fields `rules` takes from the first stage onto the stitched chart; `imagePath` gives the path an image is
 * loaded from. A blank image path names none.
 */
export function carryFirstStageFields<Source extends object>(
  target: Source,
  first: Source,
  rules: StitchedFields<Source>,
  imagePath: (path: string) => string,
): void {
  const from = first as Record<string, unknown>;
  const to = target as Record<string, unknown>;
  for (const [key, image] of carriedFieldsOf(rules)) {
    const value = from[key];
    if (!image) {
      if (value !== undefined) to[key] = value;
    } else if (typeof value === 'string' && value.trim() !== '') {
      to[key] = imagePath(value.trim());
    }
  }
}
