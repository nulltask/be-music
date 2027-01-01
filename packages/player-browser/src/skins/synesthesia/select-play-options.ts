import type { Graphics } from 'pixi.js';
import {
  CLASSIC_HI_SPEED_STEPS,
  DEFAULT_PLAY_OPTIONS,
  formatGaugeLabel,
  formatPlayVariantLabel,
  formatRulesetLabel,
  HISPEED_MAX,
  HISPEED_MIN,
  HISPEED_STEP,
  type BeMusicPlayOptions,
  type BeMusicSelectActions,
} from '@be-music/player-skin-sdk';
import { addHitArea, type PixiSelectFrame, type SkinTextOptions } from '../pixi-kit/index.ts';
import { SYN_DIM, SYN_DISPLAY_FONT, SYN_TEXT_FONT, SYN_VOID, SYN_WHITE } from './style.ts';

export interface QuickOption {
  label: string;
  value: string;
  /** The value is a figure, which keeps its place as it changes; any other value is a name, which may scroll. */
  numeric?: true;
  step?: (direction: -1 | 1) => void;
  reset?: () => void;
}

const DOUBLE_MODES = new Set(['10 KEYS', '14 KEYS', '24d KEYS']);
const ROW_HEIGHT = 29;
export const LANDSCAPE_QUICK_OPTIONS_INSET = 39;

/** The columns of the strip: one row in landscape, two in portrait. */
export function quickOptionColumns(count: number, portrait: boolean): number {
  return portrait ? Math.max(4, Math.ceil(count / 2)) : count;
}

/** The judge ruleset's item, or none when the host gives no way to change it. */
function rulesetOption({ judgeRuleset, actions }: Pick<PixiSelectFrame, 'judgeRuleset' | 'actions'>): QuickOption[] {
  if (judgeRuleset === undefined || actions.setJudgeRuleset === undefined) return [];
  const { selected, default: initial } = judgeRuleset;
  return [
    {
      label: 'RULESET',
      value: formatRulesetLabel(selected),
      step: (direction) => actions.cycleJudgeRuleset?.(direction),
      reset: () => actions.setJudgeRuleset?.(initial),
    },
  ];
}

/** The hi-speed one step on, in the unit it is set in: a floating speed, a level or a multiplier. */
function steppedHiSpeed(options: BeMusicPlayOptions, direction: -1 | 1): Partial<BeMusicPlayOptions> {
  if (options.floatingHiSpeed) return { hiSpeed: stepNumber(options.hiSpeed, direction * 0.5, 0.5, 10) };
  if (options.normalHiSpeedLevel > 0)
    return { normalHiSpeedLevel: stepNumber(options.normalHiSpeedLevel, direction, 1, 20) };
  if (options.classicHiSpeed) {
    const steps = CLASSIC_HI_SPEED_STEPS;
    const index = steps.indexOf(options.hiSpeed);
    const next =
      index < 0 ? (direction === 1 ? 0 : steps.length - 1) : (index + direction + steps.length) % steps.length;
    return { hiSpeed: steps[next]! };
  }
  return { hiSpeed: stepNumber(options.hiSpeed, direction * HISPEED_STEP, HISPEED_MIN, HISPEED_MAX) };
}

function resetHiSpeed(options: BeMusicPlayOptions): Partial<BeMusicPlayOptions> {
  const { normalHiSpeedLevel, hiSpeed } = DEFAULT_PLAY_OPTIONS;
  return options.normalHiSpeedLevel > 0 && !options.floatingHiSpeed ? { normalHiSpeedLevel, hiSpeed } : { hiSpeed };
}

function isSuddenOn({ laneCover, hiddenSudden1P }: BeMusicPlayOptions): boolean {
  return laneCover && (hiddenSudden1P === 'SUDDEN' || hiddenSudden1P === 'HID+SUD');
}

/** SUDDEN+ turned on, with the lane cover it needs, or off. HIDDEN stays as it is. */
function withSudden({ hiddenSudden1P }: BeMusicPlayOptions, enabled: boolean): Partial<BeMusicPlayOptions> {
  const hidden = hiddenSudden1P === 'HIDDEN' || hiddenSudden1P === 'HID+SUD';
  if (enabled) return { laneCover: true, hiddenSudden1P: hidden ? 'HID+SUD' : 'SUDDEN' };
  return { hiddenSudden1P: hidden ? 'HIDDEN' : 'OFF' };
}

/** The strip's items from the left, for the chart under the cursor. */
export function quickPlayOptions(
  frame: Pick<PixiSelectFrame, 'playOptions' | 'actions' | 'focusedChart' | 'judgeRuleset'>,
): QuickOption[] {
  const { playOptions: options, actions, focusedChart } = frame;
  const double = focusedChart !== undefined && DOUBLE_MODES.has(formatPlayVariantLabel(focusedChart));
  const measured = options.floatingHiSpeed || options.normalHiSpeedLevel > 0;
  const cycle = (key: Parameters<BeMusicSelectActions['cyclePlayOption']>[0]) => ({
    step: (direction: -1 | 1) => actions.cyclePlayOption(key, direction),
    reset: () => actions.setPlayOption(key, DEFAULT_PLAY_OPTIONS[key]),
  });
  // `options` is out of date for a second click before the next frame, so a step works from those at the click.
  const update: NonNullable<BeMusicSelectActions['updatePlayOptions']> = (change) =>
    actions.updatePlayOptions?.(change);
  const items: QuickOption[] = [
    ...rulesetOption(frame),
    {
      label: double ? 'NOTES 1P' : 'NOTES',
      value: options.random1P === 'OFF' ? 'NORMAL' : options.random1P,
      ...cycle('random1P'),
    },
    { label: 'GAUGE', value: formatGaugeLabel(options.gauge1P) ?? '', ...cycle('gauge1P') },
    {
      label: 'HS-FIX',
      value: options.hsFix,
      ...(measured || options.classicHiSpeed ? {} : cycle('hsFix')),
    },
    {
      label: options.floatingHiSpeed ? 'FLOATING HS' : 'HI-SPEED',
      value:
        options.normalHiSpeedLevel > 0 && !options.floatingHiSpeed
          ? `LV ${options.normalHiSpeedLevel}`
          : String(options.hiSpeed),
      numeric: true,
      step: (direction) => update((current) => steppedHiSpeed(current, direction)),
      reset: () => update(resetHiSpeed),
    },
    {
      label: 'SUDDEN+',
      value: isSuddenOn(options) ? 'ON' : 'OFF',
      step: () => update((current) => withSudden(current, !isSuddenOn(current))),
      reset: () => update((current) => withSudden(current, false)),
    },
    {
      label: 'COVER HEIGHT',
      value: `${Math.round(options.shutter * 100)}%`,
      numeric: true,
      step: (direction) => update(({ shutter }) => ({ shutter: stepNumber(shutter, direction * 0.05, 0.05, 0.95) })),
      reset: () => actions.setPlayOption('shutter', DEFAULT_PLAY_OPTIONS.shutter),
    },
  ];
  if (double)
    items.push(
      {
        label: 'NOTES 2P',
        value: options.random2P === 'OFF' ? 'NORMAL' : options.random2P,
        ...cycle('random2P'),
      },
      { label: 'DP FLIP', value: options.dpFlip ? 'ON' : 'OFF', ...cycle('dpFlip') },
    );
  return items;
}

export function drawQuickPlayOptions(
  graphics: Graphics,
  addText: (text: string, x: number, y: number, options: SkinTextOptions) => void,
  frame: PixiSelectFrame,
  accent: number,
  portrait: boolean,
): void {
  const items = quickPlayOptions(frame);
  const columns = quickOptionColumns(items.length, portrait);
  const width = (frame.designWidth - 32 - 6 * (columns - 1)) / columns;
  const top = frame.designHeight - (portrait ? 94 : LANDSCAPE_QUICK_OPTIONS_INSET);
  for (const [index, item] of items.entries()) {
    const x = 16 + (index % columns) * (width + 6);
    const y = top + Math.floor(index / columns) * (ROW_HEIGHT + 5);
    const controlWidth = 18;
    const resetX = x + width - controlWidth;
    const nextX = resetX - controlWidth;
    const valueX = x + (resetX - x) / 2;
    const valueY = y + 20;
    graphics
      .rect(x, y, width, ROW_HEIGHT)
      .fill({ color: SYN_VOID, alpha: 0.96 })
      .stroke({ color: accent, width: 1, alpha: 0.32 });
    graphics.rect(resetX, y + 5, 1, ROW_HEIGHT - 10).fill({ color: accent, alpha: 0.23 });

    const textStyle: SkinTextOptions = { fontFamily: SYN_DISPLAY_FONT, anchorX: 0.5, anchorY: 0.5 };
    addText(item.label, valueX, y + 8, {
      ...textStyle,
      tabular: false,
      size: 7,
      letterSpacing: 0.8,
      fill: SYN_DIM,
      maxWidth: resetX - x - 8,
    });
    addText(item.value, valueX, valueY, {
      ...textStyle,
      tabular: item.numeric === true,
      size: 10,
      fill: item.step ? SYN_WHITE : SYN_DIM,
      // Up to the arrows' glyphs, which stand in the middle of their wider click areas.
      maxWidth: nextX - x - controlWidth + 8,
    });

    if (item.step !== undefined && item.reset !== undefined) {
      const { step, reset } = item;
      const iconStyle: SkinTextOptions = { ...textStyle, fontFamily: SYN_TEXT_FONT, size: 12, fill: accent };
      addText('‹', x + controlWidth / 2, valueY, iconStyle);
      addText('›', nextX + controlWidth / 2, valueY, iconStyle);
      addText('↺', resetX + controlWidth / 2, y + ROW_HEIGHT / 2, iconStyle);
      addHitArea(x, y, controlWidth, ROW_HEIGHT, 'pointer', () => step(-1));
      addHitArea(nextX, y, controlWidth, ROW_HEIGHT, 'pointer', () => step(1));
      addHitArea(resetX, y, controlWidth, ROW_HEIGHT, 'pointer', reset);
    }
  }
}

function stepNumber(value: number, step: number, min: number, max: number): number {
  if (step > 0 && value >= max) return min;
  if (step < 0 && value <= min) return max;
  return Math.min(max, Math.max(min, value + step));
}
