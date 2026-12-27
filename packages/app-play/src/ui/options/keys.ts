import { html, render } from 'lit';
import { optionLabel } from './labels.ts';
// The Options dialog's key config (the Keys tab): the key map the built-in skins' screens read (LR2's or beatoraja's),
// then one page per key config group (5 / 7 / 10 / 14 KEY, 9 KEY), a row per lane with the key it takes, and on the
// 5 / 7 / 10 / 14 KEY page each side's START and SELECT. Clicking a row's key waits for the next key press and gives the
// row that key; Esc cancels. A lane cannot take START's or SELECT's key, nor they a lane's. Built with the dialog as
// `this` (`OptionsDialog`); the keys are `lane-keys.ts`' and `control-keys.ts`', and a play reads them as it starts, so
// the rows are disabled during one.
import {
  CONTROL_KEY_CONFIG,
  effectiveControlKey,
  keyboardEventToTokens,
  PLAY_SCENE_KEY_CODES,
  resolveControlButtons,
  type ControlKeyId,
  type ControlScheme,
} from '@be-music/player-browser/host';
import { LANE_KEY_CONFIG, laneKeyLabel, type LaneKeyGroup } from '@be-music/player-engine/lanes';
import { assignLaneKey, effectiveLaneKey, resetLaneKeys } from '../../lane-keys.ts';
import { assignControlKey, overwriteActionKeysWithScheme } from '../../control-keys.ts';
import { buildActionKeyPage } from './action-keys.ts';
import { laneKeyConfigLabel } from './action-labels.ts';
import { KeyCapture, type KeyCaptureRow } from './key-capture.ts';

export { laneKeyConfigLabel };
import { playerLang } from '../../player-copy.ts';
import { optionLabelContent, type OptionContainer } from '../options-controls.ts';
import type { OptionsDialog } from './index.ts';

/** The page of the screens' operations (`action-keys.ts`). */
export const SCREENS_PAGE_TITLE = 'Screens';

/** Each group's page title. */
const GROUP_TITLES: Readonly<Record<LaneKeyGroup, string>> = {
  beat: '5 / 7 / 10 / 14 KEY',
  popn: '9 KEY',
  footPedal: 'FOOTPEDAL',
};

/** START's or SELECT's name in the key config (`1P START`), which `labels.ts` translates. */
export function controlKeyConfigLabel(id: ControlKeyId): string {
  const [side, button] = id.split('-');
  return `${side} ${button!.toUpperCase()}`;
}

/** A row of the key config: a lane of a group, or START / SELECT. */
type KeyConfigRow = { readonly group: LaneKeyGroup; readonly id: string } | { readonly control: ControlKeyId };

const PROMPTS = {
  en: { waiting: 'Press a key… (Esc cancels)', refused: 'That key cannot be used — press another' },
  ja: { waiting: 'キーを押してください… (Esc で取り消し)', refused: 'そのキーは使えません。別のキーを押してください' },
} as const;

/** What the overwrite of the key config by `scheme`'s keys asks first, in the player's language. */
function overwritePrompt(scheme: ControlScheme): string {
  const name = scheme === 'lr2' ? 'LR2' : 'beatoraja';
  return playerLang() === 'ja'
    ? `画面の操作のキーを ${name} のキー設定で上書きします。自分で変えたキーは元に戻ります。よろしいですか?`
    : `Overwrite the screens' keys with ${name}'s? Keys you changed go back to ${name}'s.`;
}

/** Builds the key config into `folder`. */
export function buildKeyConfigFolder(this: OptionsDialog): void {
  const capture = new KeyCapture(document.querySelector('#options-modal'));
  let repaintActionKeys: (() => void) | undefined;
  // Picking LR2's or beatoraja's controls overwrites the key config with that key map's keys (asking first when the
  // player has keys of their own it would drop); it is not a mode the keys of their own survive.
  let scheme = this.guiState.builtInControlScheme;
  this.layout?.setGroupReset('keyConfigPages', () => {
    if (schemeController.disabled) return;
    this.guiState.actionKeys = {};
    this.guiState.laneKeys = {};
    this.guiState.controlKeys = {};
    capture.stop();
    paint();
    repaintActionKeys?.();
    this.scheduleSettingsSave();
  });
  const schemeController = this.trackPlayOption(
    this.place('builtInControlScheme').addBinding(this.guiState, 'builtInControlScheme', {
      label: 'Built-in skin controls',
      options: [
        { text: 'LR2', value: 'lr2' },
        { text: 'beatoraja', value: 'beatoraja' },
      ],
    }),
  );
  schemeController.on('change', ({ value }) => {
    if (value === scheme) return;
    const next = overwriteActionKeysWithScheme(this.guiState.actionKeys, value);
    if (next !== this.guiState.actionKeys && !window.confirm(overwritePrompt(value))) {
      this.guiState.builtInControlScheme = scheme;
      schemeController.refresh();
      return;
    }
    scheme = value;
    this.guiState.actionKeys = next;
    this.scheduleSettingsSave();
    repaintActionKeys?.();
  });
  const groups = Object.keys(GROUP_TITLES) as LaneKeyGroup[];
  const tabs = this.place('keyConfigPages').addTab({
    // The screens' keys first, then each lane group's: 5 / 7 / 10 / 14 KEY, then 9 KEY.
    pages: [{ title: SCREENS_PAGE_TITLE }, ...groups.map((group) => ({ title: GROUP_TITLES[group] }))],
  });
  this.keyConfigTabs = tabs;
  const { pages } = tabs;
  const screensPage = pages[0];
  if (screensPage !== undefined) repaintActionKeys = buildActionKeyPage.call(this, screensPage, capture);
  const views: (() => void)[] = [];
  const prompts = () => PROMPTS[playerLang() === 'ja' ? 'ja' : 'en'];
  const keyOf = (row: KeyConfigRow): string =>
    'control' in row
      ? effectiveControlKey(this.guiState.controlKeys, row.control)
      : effectiveLaneKey(this.guiState.laneKeys, row.group, row.id);
  const paint = (): void => {
    for (const update of views) update();
  };
  /**
   * Whether `token` is another row's key it cannot take: START's or SELECT's, or a turntable's second key, for a 5 / 7 /
   * 10 / 14 KEY lane; a lane's (its turntable keys too) for START or SELECT. The screens could not tell them apart.
   */
  const takenByOtherKind = (row: KeyConfigRow, token: string): boolean => {
    if (!('control' in row)) {
      if (row.group === 'popn') return false;
      // A turntable's second key (Ctrl, and Space on the 1P side) stays the turntable's.
      const buttons = resolveControlButtons({ laneKeys: this.guiState.laneKeys }).get(token) ?? [];
      if (buttons.some((button) => button.endsWith('-scratch-ccw'))) return true;
      return CONTROL_KEY_CONFIG.some((entry) => effectiveControlKey(this.guiState.controlKeys, entry.id) === token);
    }
    const buttons = resolveControlButtons({ laneKeys: this.guiState.laneKeys }).get(token) ?? [];
    return buttons.some((button) => !button.endsWith('-start') && !button.endsWith('-select'));
  };
  /** Gives `row` the key `event` pressed; `false` when it is not a key for the row. */
  const take = (row: KeyConfigRow, event: KeyboardEvent): boolean => {
    const token = keyboardEventToTokens(event)[0];
    // A play keeps Esc, Pause, F5, Backspace and the arrows for itself; a key with no token cannot be a row's.
    if (token === undefined || PLAY_SCENE_KEY_CODES.has(event.code) || takenByOtherKind(row, token)) return false;
    if ('control' in row) {
      this.guiState.controlKeys = assignControlKey(this.guiState.controlKeys, row.control, token);
    } else {
      this.guiState.laneKeys = assignLaneKey(this.guiState.laneKeys, row.group, row.id, token);
    }
    this.scheduleSettingsSave();
    return true;
  };

  const addRow = (page: OptionContainer, label: string, row: KeyConfigRow): void => {
    const content = document.createElement('div');
    content.className = 'options-key-row';
    let language = playerLang();
    const captureRow: KeyCaptureRow = { take: (event) => take(row, event), paint };
    const update = (): void => {
      const state = capture.stateOf(captureRow);
      const text = state === undefined ? laneKeyLabel(keyOf(row)) : prompts()[state];
      render(
        html`<span class="options-label-wrap"
            ><span class="label options-label">${optionLabelContent(optionLabel(label, language))}</span
            ><span data-option-help-host></span
          ></span>
          <button
            type="button"
            class="btn options-key"
            data-variant="outline"
            data-size="sm"
            aria-pressed=${String(state !== undefined)}
            @click=${() => capture.toggle(captureRow)}
          >
            ${text}
          </button>`,
        content,
      );
    };
    const option = page.addElement(content, (nextLanguage) => {
      language = nextLanguage === 'ja' ? 'ja' : 'en';
      update();
    });
    option.element.dataset.optionLabel = label;
    this.trackPlayOption(option);
    views.push(update);
  };

  groups.forEach((group, groupIndex) => {
    const page = pages[groupIndex + 1];
    if (page === undefined) return;
    if (group === 'beat') {
      // Two panes side by side, 1P and 2P, each with its side's lanes, then its START and SELECT, which go with the
      // 5 / 7 / 10 / 14 KEY lanes whose keys the screens read them with.
      page.element.classList.add('options-key-panes');
      const panes = { '1P': page.addFolder({ title: '1P' }), '2P': page.addFolder({ title: '2P' }) } as const;
      for (const lane of LANE_KEY_CONFIG.beat) {
        addRow(panes[lane.side], laneKeyConfigLabel(group, lane), { group, id: lane.id });
      }
      for (const entry of CONTROL_KEY_CONFIG) {
        addRow(panes[entry.side], controlKeyConfigLabel(entry.id), { control: entry.id });
      }
    } else {
      for (const lane of LANE_KEY_CONFIG[group]) addRow(page, laneKeyConfigLabel(group, lane), { group, id: lane.id });
    }
    this.trackPlayOption(
      page.addButton({ title: 'Reset keys to defaults' }).on('click', () => {
        capture.stop();
        this.guiState.laneKeys = resetLaneKeys(this.guiState.laneKeys, group);
        if (group === 'beat') this.guiState.controlKeys = {};
        this.scheduleSettingsSave();
        paint();
      }),
    );
  });
  paint();
}
