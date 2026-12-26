import type { CourseDraft, LR2RandomMixSettings, NonstopConnection } from '@be-music/player-engine/course';
import {
  canStartCourse,
  resolveCourseView,
  resolveLibraryChartDifficultyValue,
  type CourseView,
  type DifficultyFilter,
  type LibraryChart,
  type LibraryEntry,
  type PlayOptions,
  type PlaySide,
} from '@be-music/player-scene-model';
import { LR2_BUTTON, LR2_NUM, LR2_OP, LR2_SLIDER, LR2_TEXT, LR2_TIMER } from '../ids/index.ts';
import type { LR2BarBodyKind, LR2BarBodySource, LR2BarLevelKind } from '../skin.ts';
import { isLR2CatalogGap, lr2ChartNotes, lr2UnansweredNumber } from './chart-facts.ts';
import { lr2PlayLevel, resolveLR2KeyModeOp } from './chart.ts';
import {
  resolveLR2CourseConnectionText,
  resolveLR2CourseDraftInfo,
  resolveLR2CourseIRButtonState,
  resolveLR2CourseIRText,
  resolveLR2CourseMakerButtonState,
  resolveLR2CourseMakerOps,
  resolveLR2CourseMakerText,
  resolveLR2RandomMixButtonState,
  resolveLR2RandomMixText,
  resolveLR2CourseNumber,
  resolveLR2CourseStageDifficultyOps,
  resolveLR2CourseText,
} from './course.ts';
import { LR2_BUTTON_OPTIONS, LR2_DIFFICULTY_FILTER_BUTTONS } from './options.ts';
import { resolveLR2LampOp } from './records.ts';
import {
  isLR2HostNumber,
  lr2ClockNumber,
  lr2TimerUpdate,
  type LR2Clock,
  type LR2SceneState,
  type LR2TimerUpdate,
} from './scene-state.ts';
import {
  resolveLR2SongSceneBargraph,
  resolveLR2SongSceneButton,
  resolveLR2SongSceneNumber,
  resolveLR2SongSceneOps,
  resolveLR2SongSceneSlider,
  resolveLR2SongSceneText,
  type LR2SongSceneInput,
} from './song-scene.ts';

/** The course being made on the select screen, when the player makes courses (LR2's course maker). */
export interface LR2CourseMakerInput {
  /** The course being made; absent while none is. */
  readonly draft?: CourseDraft;
  /** The connection a new NONSTOP course gets (text 198, button 268). */
  readonly defaultConnection: NonstopConnection;
  /** What the course name (text 170) reads while the name being made is empty. */
  readonly namePrompt?: string;
  /** The RANDOM MIX settings (texts 190-196, buttons 260-266); absent from hosts without a RANDOM MIX bar. */
  readonly randomMixSettings?: LR2RandomMixSettings;
}

/**
 * What the LR2 select screen shows: the bar under the cursor with what the player has on it (the record, the rival, the
 * folder's charts, the ranking), the player's options, the screen's state.
 */
export interface LR2SelectInput extends Omit<LR2SongSceneInput, 'course' | 'courseNotes' | 'options'> {
  /** The bar under the cursor (a session reads it with `focusedEntry(library, browse)`); none on an empty list. */
  readonly focused?: LibraryEntry;
  /** The player's play options: the option ops, the option panel's labels, buttons and sliders. */
  readonly options: PlayOptions;
  /** The option panels open (1-9): ops 21-29, or op 20 while none is. */
  readonly openPanels?: Iterable<number>;
  /** The search word shown (text 30). */
  readonly searchText?: string;
  /** The cursor's place in the list as it is drawn, 0..1 (slider 1): a sliding list lags the cursor. */
  readonly listPosition?: number;
  /** Whether the chart under the cursor is a favourite (button 90). */
  readonly favorite?: boolean;
  /** The course maker, when the player makes courses. */
  readonly courseMaker?: LR2CourseMakerInput;
  /** The time now (numbers 21-26). */
  readonly clock?: LR2Clock;
  /** The frame rate (number 20). */
  readonly fps?: number;
}

/** The LR2 select screen's state: a {@link LR2SceneState}, the cell each button draws and the fill of each bar graph. */
export interface LR2SelectState extends LR2SceneState {
  /** The cell a `#SRC_BUTTON` of this `type` draws (`LR2_BUTTON`); the caller clamps it to the button's cells. */
  button(type: number): number | undefined;
  /** How full a `#SRC_BARGRAPH` of this `type` is, 0..1; `undefined` leaves it undrawn. */
  bargraph(type: number): number | undefined;
}

/** The bar under the cursor: its chart or course, and the input as the shared resolvers read it. */
interface SelectBar {
  readonly chart?: LibraryChart;
  readonly course?: CourseView;
  readonly scene: LR2SongSceneInput;
}

function selectBar(input: LR2SelectInput): SelectBar {
  const focused = input.focused;
  if (focused?.kind === 'chart') return { chart: focused.chart, scene: input };
  if (focused?.kind !== 'course') {
    // A folder has no record, rival or ranking of its own.
    const { record: _record, separateLamps: _separate, rival: _rival, ranking: _ranking, ...scene } = input;
    return { scene };
  }
  const courseNotes = focused.course.stages.reduce(
    (notes, { chart }) => notes + ((chart !== undefined ? lr2ChartNotes(chart) : undefined) ?? 0),
    0,
  );
  return { course: resolveCourseView(focused.course), scene: { ...input, courseNotes } };
}

function selectOps(input: LR2SelectInput, bar: SelectBar): Set<number> {
  const { chart, course, scene } = bar;
  // The course ops come from the scene helper with the course; the chart's own are off on its bar.
  const ops = resolveLR2SongSceneOps(chart, course !== undefined ? { ...scene, course } : scene, {
    // The course's gauge is a play's: the option shows on select.
    course: false,
  });
  // LR2 lights LOADED off the play's READY timer, which runs on the play screen only.
  ops.add(LR2_OP.LOADING);
  // Op 20 while no option panel is open, 21-29 while panel 1-9 is.
  for (const panel of input.openPanels ?? []) {
    if (panel < 1 || panel > 9) continue;
    ops.add(LR2_OP.PANEL1 + panel - 1);
    ops.delete(LR2_OP.NO_PANEL);
  }
  // A folder bar lights op 1 (OpenLR2 `GetOptionFlag_dst`: LR2's folder, level-folder and custom-folder bars).
  if (input.focused?.kind === 'folder') ops.add(LR2_OP.FOLDER_BAR);
  // Ops 700-745: the difficulty of the selected course's stages 1-5 (the `x0` ops on any other bar, as LR2 reads 0).
  for (const op of resolveLR2CourseStageDifficultyOps(course)) ops.add(op);
  if (input.courseMaker !== undefined) {
    for (const op of resolveLR2CourseMakerOps(input.courseMaker.draft, course?.stages.length)) ops.add(op);
  }
  if (input.focused?.kind === 'course') {
    if (canStartCourse(input.focused.course)) ops.add(LR2_OP.PLAYABLE_BAR);
    // The course's best lamp (ops 100-105), from the player's record on it as LR2 keeps one per course.
    ops.add(resolveLR2LampOp(input.record?.lamp));
  }
  return ops;
}

/** LR2 texts 171-179 on a bar that is not a course: the connection slots read `DISABLE` (OpenLR2 L8400-L8405). */
function noCourseConnectionText(st: number): string | undefined {
  return st >= LR2_TEXT.COURSE_CONNECTION1 && st <= LR2_TEXT.COURSE_CONNECTION9 ? 'DISABLE' : undefined;
}

/** The IR flag (`release`) of the course bar under the cursor; `undefined` on any other bar. */
function focusedCourseRelease(input: LR2SelectInput): boolean | undefined {
  return input.focused?.kind === 'course' ? input.focused.course.definition.release : undefined;
}

function selectText(st: number, input: LR2SelectInput, bar: SelectBar): string | undefined {
  const { chart, course, scene } = bar;
  switch (st) {
    case LR2_TEXT.SEARCH_WORD:
      return input.searchText ?? '';
    case LR2_TEXT.SKIN_NAME:
      return 'LR2 SELECT';
    case LR2_TEXT.SKIN_AUTHOR:
      return '';
  }
  const maker = input.courseMaker;
  // While a course is being made, its songs and name take the course texts (150-170) over from the selected bar.
  const textCourse =
    maker?.draft !== undefined ? resolveLR2CourseDraftInfo(maker.draft, maker.namePrompt ?? '') : course;
  return (
    (textCourse !== undefined ? resolveLR2CourseText(st, textCourse) : undefined) ??
    (course !== undefined ? resolveLR2CourseConnectionText(st, course) : noCourseConnectionText(st)) ??
    resolveLR2CourseIRText(st, focusedCourseRelease(input)) ??
    (maker !== undefined ? resolveLR2CourseMakerText(st, maker.defaultConnection) : undefined) ??
    (maker?.randomMixSettings !== undefined ? resolveLR2RandomMixText(st, maker.randomMixSettings) : undefined) ??
    // LR2 names the rival whose numbers it shows, and the target of the options without one.
    resolveLR2SongSceneText(st, chart, scene, scene.rival, chart !== undefined ? resolveLR2KeyModeOp(chart) : undefined)
  );
}

/** The BPM of a chart not playing (160): its `#DISPLAYBPM`, else the one it starts at. */
function startBPM(chart: LibraryChart): number | undefined {
  const displayBPM = Number(chart.chart.bms.displayBPM);
  if (Number.isFinite(displayBPM) && displayBPM > 0) return Math.round(displayBPM);
  return chart.catalogStats === undefined ? chart.bpm : chart.catalogStats.bpm?.initial;
}

function selectNumber(num: number, input: LR2SelectInput, bar: SelectBar): number | undefined {
  const { chart, course, scene } = bar;
  if (num === LR2_NUM.FPS) return input.fps;
  if (isLR2HostNumber(num)) return lr2ClockNumber(num, input.clock);
  if (isLR2CatalogGap(num, chart)) return undefined;
  if (num === LR2_NUM.BPM && chart !== undefined) return startBPM(chart);
  return (
    (course !== undefined ? resolveLR2CourseNumber(num, course) : undefined) ??
    resolveLR2SongSceneNumber(num, chart, scene) ??
    lr2UnansweredNumber(num)
  );
}

/**
 * The LR2 select screen's state for the bar under the cursor: the select ops (the option ops, the focused chart's or
 * course's and what the player has on it, the course stages' difficulties, the course maker's ops, the open panels and
 * the skin's custom options), the numbers (the clock, the options, the focused chart, its best record and folder, the
 * rival, the course), the texts (the focused chart, the option panel, the course and the course being made, the search
 * word), the button cells, the sliders and the bar graphs (the levels and the best record).
 */
export function resolveLR2SelectState(input: LR2SelectInput): LR2SelectState {
  const bar = selectBar(input);
  const { course } = bar;
  const maker = input.courseMaker;
  return {
    ops: selectOps(input, bar),
    number: (num) => selectNumber(num, input, bar),
    text: (st) => selectText(st, input, bar),
    slider: (type) =>
      type === LR2_SLIDER.SELECT_POSITION ? input.listPosition : resolveLR2SongSceneSlider(type, input),
    bargraph: (type) => resolveLR2SongSceneBargraph(type, bar.chart, bar.scene),
    button: (type) =>
      resolveLR2CourseIRButtonState(type, focusedCourseRelease(input)) ??
      (maker !== undefined ? resolveLR2CourseMakerButtonState(type, course, maker.defaultConnection) : undefined) ??
      (maker?.randomMixSettings !== undefined
        ? resolveLR2RandomMixButtonState(type, maker.randomMixSettings)
        : undefined) ??
      (type === LR2_BUTTON.FAVORITE ? (input.favorite === true ? 1 : 0) : undefined) ??
      resolveLR2SongSceneButton(type, input),
  };
}

/** A play option a select button cycles through its choices (`PLAY_OPTION_CHOICES`). */
export type LR2CycledOption = Exclude<keyof PlayOptions, 'hiSpeed' | 'shutter' | 'autoPlay'>;

/** What an LR2 select button asks for (its `#SRC_BUTTON` `type`); the course maker's buttons have their own. */
export type LR2SelectButtonAction =
  /** Open or close option panel 1-9. */
  | { readonly kind: 'panel'; readonly panel: number }
  /** Step a side's hi-speed; the button's `plusOnly` says which way. */
  | { readonly kind: 'hi-speed'; readonly side: PlaySide }
  /** Step the judge timing by 1 ms within ±99 (`stepLR2JudgeTiming`), up or down by the half clicked. */
  | { readonly kind: 'judge-timing' }
  /** Move a play option to its next choice. */
  | { readonly kind: 'cycle-option'; readonly option: LR2CycledOption }
  /** Step the rate of the SCORE RATE target (`stepLR2TargetRate`). */
  | { readonly kind: 'target-rate' }
  /** Switch LIFT on or off, on both sides. */
  | { readonly kind: 'lift' }
  /** Make the chart a favourite, or stop. */
  | { readonly kind: 'favorite' }
  /** Show the skin's help text `file` (0-9, `readLR2HelpFile`). */
  | { readonly kind: 'help'; readonly file: number }
  /** Set the difficulty filter. */
  | { readonly kind: 'set-difficulty-filter'; readonly value: DifficultyFilter }
  /** Step the rule replays are saved by (`stepLR2ReplaySave`). */
  | { readonly kind: 'replay-save' }
  /** Play the selected bar, with AUTOPLAY, or its replay; show the chart's text file; open the key config or skins. */
  | { readonly kind: 'play' | 'autoplay' | 'replay' | 'read-text' | 'key-config' | 'skin-select' };

/**
 * What an LR2 select button does (`#SRC_BUTTON` `type`): toggle a panel (1-9), step a hi-speed (57 / 58) or the judge
 * timing (74), cycle a play option (10-12, 40-46, 50, 51, 54-56, 70, 72, 73, 75, 77), step the target's rate (76) or
 * the rule replays are saved by (83),
 * switch LIFT (331) or the chart's favourite mark (90), set the difficulty filter (91-96), show a help text (200-209),
 * or play, play with AUTOPLAY, show the text file, replay, or open the key config or skin select (15, 16, 17, 19, 13,
 * 14). `undefined` for any other button, the course maker's included (`resolveLR2CourseMakerAction`).
 */
export function resolveLR2SelectButton(type: number): LR2SelectButtonAction | undefined {
  if (type >= LR2_BUTTON.PANEL1 && type <= LR2_BUTTON.PANEL9) return { kind: 'panel', panel: type };
  if (type === LR2_BUTTON.HISPEED_1P) return { kind: 'hi-speed', side: '1P' };
  if (type === LR2_BUTTON.HISPEED_2P) return { kind: 'hi-speed', side: '2P' };
  if (type === LR2_BUTTON.JUDGE_TIMING) return { kind: 'judge-timing' };
  const option: LR2CycledOption | undefined = LR2_BUTTON_OPTIONS[type];
  if (option !== undefined) return { kind: 'cycle-option', option };
  const difficulty = LR2_DIFFICULTY_FILTER_BUTTONS[type];
  if (difficulty !== undefined) return { kind: 'set-difficulty-filter', value: difficulty };
  if (type >= LR2_BUTTON.HELP_FILE && type < LR2_BUTTON.HELP_FILE + 10) {
    return { kind: 'help', file: type - LR2_BUTTON.HELP_FILE };
  }
  switch (type) {
    case LR2_BUTTON.TARGET_RATE:
      return { kind: 'target-rate' };
    case LR2_BUTTON.LIFT:
      return { kind: 'lift' };
    case LR2_BUTTON.FAVORITE:
      return { kind: 'favorite' };
    case LR2_BUTTON.PLAY:
      return { kind: 'play' };
    case LR2_BUTTON.AUTOPLAY:
      return { kind: 'autoplay' };
    case LR2_BUTTON.REPLAY:
      return { kind: 'replay' };
    case LR2_BUTTON.REPLAY_SAVE:
      return { kind: 'replay-save' };
    case LR2_BUTTON.READ_TEXT:
      return { kind: 'read-text' };
    case LR2_BUTTON.KEY_CONFIG:
      return { kind: 'key-config' };
    case LR2_BUTTON.SKIN_SELECT:
      return { kind: 'skin-select' };
    default:
      return undefined;
  }
}

/**
 * Which way a click steps a value button: its `plusOnly` column (1 up, 2 or a negative down), or with 0 the `half`
 * clicked, the right one up and the left one down (`ButtonByInput`; beatoraja reads the column alike).
 */
export function resolveLR2ButtonStep(plusOnly: number, half: 1 | -1): 1 | -1 {
  if (plusOnly === 2 || plusOnly < 0) return -1;
  return plusOnly > 0 ? 1 : half;
}

/** The `#SRC_BAR_BODY` kind LR2 draws for a bar. */
function barBodyKind(entry: LibraryEntry | undefined): LR2BarBodyKind {
  if (entry?.kind === 'folder') return entry.folder.courses !== undefined ? 'courseFolder' : 'folder';
  if (entry?.kind !== 'course') return 'song';
  // LR2's NEW COURSE bar (body 7, "make a course"), its RANDOM MIX bar and beatoraja's random course (body 9). A drawn
  // RANDOM MIX is an ordinary course (body 8), as LR2 lists it.
  if (entry.course.newCourse === true) return 'courseCreate';
  if (entry.course.randomMix === true || entry.course.random !== undefined) return 'randomCourse';
  return 'course';
}

/**
 * The bar body a bar of the list draws (`#SRC_BAR_BODY`): a chart takes body 0, a folder 1, a folder of courses 6 (else
 * 1), a course 8, a NEW COURSE bar 7 and a RANDOM MIX bar or random course 9 (each else 8). Anything the skin lacks falls back to the
 * chart body, then the first body. A slot with no bar (past either end of the list) still gets a body, as LR2's rail
 * draws past the end of the list.
 */
export function pickLR2BarBody(
  bodies: readonly LR2BarBodySource[],
  entry: LibraryEntry | undefined,
): LR2BarBodySource | undefined {
  if (bodies.length === 0) return undefined;
  const kind = barBodyKind(entry);
  const fallback: LR2BarBodyKind | undefined =
    kind === 'courseFolder' ? 'folder' : kind === 'courseCreate' || kind === 'randomCourse' ? 'course' : undefined;
  return (
    bodies.find((body) => body.kind === kind) ??
    (fallback !== undefined ? bodies.find((body) => body.kind === fallback) : undefined) ??
    bodies.find((body) => body.kind === 'song') ??
    bodies[0]
  );
}

const BAR_LEVEL_KINDS: readonly LR2BarLevelKind[] = ['undefined', 'beginner', 'normal', 'hyper', 'another', 'insane'];

/**
 * The level a chart bar draws (`#SRC_BAR_LEVEL`): the chart's play level, in the level kind of its `#DIFFICULTY`
 * (`undefined` for none; LR2's internet-ranking kind is never a chart's). None for a chart without a numeric level.
 */
export function resolveLR2BarLevel(chart: LibraryChart): { kind: LR2BarLevelKind; level: number } | undefined {
  const level = lr2PlayLevel(chart);
  if (level === undefined) return undefined;
  const difficulty = resolveLibraryChartDifficultyValue(chart);
  const kind = difficulty !== undefined ? (BAR_LEVEL_KINDS[difficulty] ?? 'undefined') : 'undefined';
  return { kind, level };
}

/** A moment of the select screen that starts LR2 timers. */
export type LR2SelectTimerEvent =
  /** The screen appears: timer 0, and the bar-change timer (11) so the bars slide in. */
  | { readonly kind: 'scene-start'; readonly at: number }
  /** The cursor moves by `delta` bars: timers 10 and 11, and 12 (up) or 13 (down). */
  | { readonly kind: 'cursor'; readonly delta: number; readonly at: number }
  /** Option panel 1-9 opens or closes: its open timer (21-29) runs while it is open, its close timer (31-39) from then. */
  | { readonly kind: 'panel'; readonly panel: number; readonly open: boolean; readonly at: number }
  /** Making a course starts (timer 17) or ends (timer 18). */
  | { readonly kind: 'course-making'; readonly making: boolean; readonly at: number }
  /** The list has slid to the cursor: timer 10, which runs while the bars move, stops. */
  | { readonly kind: 'list-stop'; readonly at: number }
  /** The chart's text (readme) opens (timer 15) or closes (timer 16). */
  | { readonly kind: 'read-text'; readonly open: boolean; readonly at: number };

/** The LR2 timers a moment of the select screen starts and stops. */
export function resolveLR2SelectTimers(event: LR2SelectTimerEvent): LR2TimerUpdate {
  switch (event.kind) {
    case 'scene-start':
      return lr2TimerUpdate([LR2_TIMER.SCENE_START, LR2_TIMER.SONG_BAR_CHANGE], event.at);
    case 'cursor':
      return lr2TimerUpdate(
        [
          LR2_TIMER.SONG_BAR_MOVE,
          LR2_TIMER.SONG_BAR_CHANGE,
          event.delta < 0 ? LR2_TIMER.SONG_BAR_UP : LR2_TIMER.SONG_BAR_DOWN,
        ],
        event.at,
      );
    case 'panel': {
      if (event.panel < 1 || event.panel > 9) return lr2TimerUpdate([], event.at);
      const open = LR2_TIMER.PANEL1_OPEN + event.panel - 1;
      const close = LR2_TIMER.PANEL1_CLOSE + event.panel - 1;
      return event.open ? lr2TimerUpdate([open], event.at, [close]) : lr2TimerUpdate([close], event.at, [open]);
    }
    case 'course-making':
      return event.making
        ? lr2TimerUpdate([LR2_TIMER.COURSE_MAKING_START], event.at, [LR2_TIMER.COURSE_MAKING_END])
        : lr2TimerUpdate([LR2_TIMER.COURSE_MAKING_END], event.at, [LR2_TIMER.COURSE_MAKING_START]);
    case 'list-stop':
      return lr2TimerUpdate([], event.at, [LR2_TIMER.SONG_BAR_MOVE]);
    case 'read-text':
      return event.open
        ? lr2TimerUpdate([LR2_TIMER.READ_TEXT_OPEN], event.at, [LR2_TIMER.READ_TEXT_CLOSE])
        : lr2TimerUpdate([LR2_TIMER.READ_TEXT_CLOSE], event.at, [LR2_TIMER.READ_TEXT_OPEN]);
  }
}
