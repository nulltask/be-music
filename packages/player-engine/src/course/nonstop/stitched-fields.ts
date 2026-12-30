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
