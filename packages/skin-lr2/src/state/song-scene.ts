import { resolveChartTotal } from '@be-music/chart-model';
import type { CourseView, LibraryChart, PlayOptions, PlaySide, ReplayAutoSaveRule } from '@be-music/player-scene-model';
import { LR2_NUM, LR2_OP, LR2_TEXT } from '../ids/index.ts';
import {
  addLR2ChartFactOps,
  resolveLR2ChartFactBargraph,
  resolveLR2ChartFactNumber,
  type LR2ChartFacts,
} from './chart-facts.ts';
import { addLR2ChartOps, resolveLR2ChartText, resolveLR2KeyModeOps } from './chart.ts';
import { resolveLR2CourseNumber, resolveLR2CourseOps, resolveLR2CourseText } from './course.ts';
import {
  lr2ReplaySaveText,
  resolveLR2HostButton,
  resolveLR2VolumeNumber,
  resolveLR2VolumeSlider,
  type LR2Volumes,
} from './host-settings.ts';
import {
  addLR2PlayOptionOps,
  lr2TargetName,
  resolveLR2OptionButton,
  resolveLR2OptionNumber,
  resolveLR2OptionSlider,
  resolveLR2OptionText,
  type LR2OpContext,
} from './options.ts';

/**
 * What the decide, play and result screens share: the chart chosen on select, what the player has on it, the options
 * and the course. LR2 answers one set of ids from one state on every screen, so a skin may draw the best record on the
 * play screen or the option labels on the result. Each field is optional; without it the ids read what LR2 reads
 * without the thing (0, -1, an off option).
 */
export interface LR2SongSceneInput extends LR2ChartFacts {
  /** The play options the play runs with: the option ops, numbers (10-15, 421 / 422), labels (60-85) and buttons. */
  readonly options?: Partial<PlayOptions>;
  /** The course the chart is a stage of (with the stage being played), or a whole course run: its ops and values. */
  readonly course?: CourseView;
  /** The skin's selected custom options: their ops (900-999). */
  readonly customOps?: Iterable<number>;
  /** The player's volumes (numbers 57-59, sliders 17-19, button 31), when the host tells. */
  readonly volumes?: LR2Volumes;
  /** The rule the replay of a play is saved by (text 81, button 83), when the host keeps replays. */
  readonly replaySave?: ReplayAutoSaveRule;
  /** The player's name (text 2); `PLAYER` when absent. */
  readonly playerName?: string;
  /** The TOTAL the gauge runs on (OpenLR2's number 301); the chart's `#TOTAL` when absent. */
  readonly gaugeTotal?: number;
  /**
   * The lane arrangement a lane option made of each side, as OpenLR2 draws it (numbers 295 / 418): one digit per key
   * lane from the first on, the key its notes come from (`1234567` as written). 0 when absent.
   */
  readonly laneLayouts?: Readonly<Partial<Record<PlaySide, number>>>;
}

/** What a screen knows of the play beside the options, for {@link resolveLR2SongSceneOps}. */
export interface LR2SongSceneContext extends Omit<LR2OpContext, 'doublePlay' | 'customBGASize'> {
  /** The options the play ran with, where they say more than the input's. */
  readonly options?: Partial<PlayOptions>;
  /** The key-mode ops where the lanes played say more than the chart (`resolveLR2PlayKeyModeOps`). */
  readonly keyModeOps?: readonly number[];
}

/**
 * The ops the decide, play and result screens share: the chart's (2 / 5, 160-164, 170-195), the player's facts on it
 * (`addLR2ChartFactOps`), the options' (`addLR2PlayOptionOps`), no option panel (20), the course's and the
 * skin's custom ones. A course takes op 3 (a course bar) in place of 2, as the bar chosen is the course.
 */
export function resolveLR2SongSceneOps(
  chart: LibraryChart | undefined,
  input: LR2SongSceneInput,
  context: LR2SongSceneContext = {},
): Set<number> {
  const options = context.options ?? input.options ?? {};
  const keyModeOps = context.keyModeOps ?? (chart !== undefined ? resolveLR2KeyModeOps(chart, options.battleMode) : []);
  const ops = new Set<number>([LR2_OP.NO_PANEL]);
  if (input.customOps !== undefined) for (const op of input.customOps) ops.add(op);
  // Read before the option ops, which add the player's size.
  const customBGASize = ops.has(LR2_OP.BGA_NORMAL) || ops.has(LR2_OP.BGA_EXTEND);
  addLR2ChartOps(ops, chart);
  for (const op of keyModeOps) ops.add(op);
  addLR2ChartFactOps(ops, chart, input);
  addLR2PlayOptionOps(ops, options, {
    autoPlay: context.autoPlay === true,
    replay: context.replay === true,
    course: context.course ?? input.course !== undefined,
    doublePlay: keyModeOps.includes(LR2_OP.KEYS_14) || keyModeOps.includes(LR2_OP.KEYS_10),
    customBGASize,
  });
  if (input.course !== undefined) {
    ops.delete(LR2_OP.SONG_BAR);
    ops.add(LR2_OP.COURSE_BAR);
    for (const op of resolveLR2CourseOps(input.course)) ops.add(op);
  }
  return ops;
}

/**
 * The numbers the decide, play and result screens share: the course's stage levels (250-259), the chart's and the
 * records' (`resolveLR2ChartFactNumber`), the options' (`resolveLR2OptionNumber`), the volumes (57-59), and OpenLR2's
 * `#TOTAL` (301) and lane arrangements (295 / 418). `undefined` for any other number.
 */
export function resolveLR2SongSceneNumber(
  num: number,
  chart: LibraryChart | undefined,
  input: LR2SongSceneInput,
): number | undefined {
  switch (num) {
    case LR2_NUM.GAUGE_TOTAL:
      return Math.trunc(
        input.gaugeTotal ?? (chart === undefined ? undefined : resolveChartTotal(chart.chart).value) ?? 0,
      );
    case LR2_NUM.LANE_LAYOUT_1P:
      return input.laneLayouts?.['1P'] ?? 0;
    case LR2_NUM.LANE_LAYOUT_2P:
      return input.laneLayouts?.['2P'] ?? 0;
    default:
      return (
        (input.course !== undefined ? resolveLR2CourseNumber(num, input.course) : undefined) ??
        resolveLR2ChartFactNumber(num, chart, input) ??
        resolveLR2OptionNumber(num, input.options ?? {}) ??
        resolveLR2VolumeNumber(num, input.volumes)
      );
  }
}

/** The name LR2 gives the target (text 1): the one passed, the option's, the rival's, or its NO TARGET. */
export function lr2TargetText(
  name: string | undefined,
  options: Partial<PlayOptions>,
  rival: { readonly name?: string } | undefined,
): string {
  return name ?? lr2TargetName(options) ?? rival?.name ?? 'NO TARGET';
}

/**
 * The texts the decide, play and result screens share: the target's name (1) and the player's (2), the course's titles
 * (150-170), the option labels (60-85) and the chart's texts (10-29). `undefined` for any other text.
 */
export function resolveLR2SongSceneText(
  st: number,
  chart: LibraryChart | undefined,
  input: LR2SongSceneInput,
  target: { readonly name?: string } | undefined,
  keyModeOp: number | undefined,
): string | undefined {
  const options = input.options ?? {};
  if (st === LR2_TEXT.RIVAL) return lr2TargetText(target?.name, options, input.rival);
  if (st === LR2_TEXT.PLAYER) return input.playerName ?? 'PLAYER';
  if (st === LR2_TEXT.OPTION_REPLAY_SAVE && input.replaySave !== undefined) return lr2ReplaySaveText(input.replaySave);
  return (
    (input.course !== undefined ? resolveLR2CourseText(st, input.course) : undefined) ??
    resolveLR2OptionText(st, options, keyModeOp) ??
    (chart !== undefined ? resolveLR2ChartText(st, chart) : undefined)
  );
}

/** The cell a button draws on every screen: the option (`resolveLR2OptionButton`) or the host's setting it shows. */
export function resolveLR2SongSceneButton(type: number, input: LR2SongSceneInput): number | undefined {
  return resolveLR2HostButton(type, input) ?? resolveLR2OptionButton(type, input.options ?? {});
}

/** Where a slider every screen has stands, 0..1: an option's (`resolveLR2OptionSlider`) or a volume's. */
export function resolveLR2SongSceneSlider(type: number, input: LR2SongSceneInput): number | undefined {
  return resolveLR2VolumeSlider(type, input.volumes) ?? resolveLR2OptionSlider(type, input.options ?? {});
}

/** The bar graphs those screens share: the levels and the best record (`resolveLR2ChartFactBargraph`). */
export function resolveLR2SongSceneBargraph(
  type: number,
  chart: LibraryChart | undefined,
  input: LR2SongSceneInput,
): number | undefined {
  return resolveLR2ChartFactBargraph(type, chart, input);
}
