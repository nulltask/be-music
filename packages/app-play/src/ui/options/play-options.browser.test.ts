import { type BeMusicReplay, createReplayRules } from '@be-music/player-engine/replay';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import { OPTIONS_LAYOUT } from '../../option-defaults.ts';
import { playOptionsFromGUI, PlayOptionsService } from '../../services/play-options.ts';
import { createPlayerGUIState } from '../../services/settings.ts';
import type { PlayerGUIState } from '../../types.ts';
import { OptionFolder } from '../options-controls.ts';
import { OptionsDialog, type OptionsDialogDeps } from './index.ts';
import { OptionLayout } from './layout.ts';
import { buildPlayOptionsFolder } from './play-options.ts';
import { SkinSettingsStore } from '../../skin-settings.ts';

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
});

/** The dialog's Play options, wired to the app's play options service as `app.ts` wires them. */
function build(settings: Partial<PlayerGUIState>) {
  const guiState = createPlayerGUIState({
    settings: {},
    signals: {} as never,
    devicePixelRatio: 1,
    builtInSkinId: () => 'default',
    actions: { openFolder: vi.fn(), openFiles: vi.fn(), screenshot: vi.fn() },
  });
  Object.assign(guiState, settings);
  const service = new PlayOptionsService(playOptionsFromGUI(guiState), guiState);
  const menu = new OptionsDialog({
    settings: guiState,
    startSettings: {},
    skinSettings: new SkinSettingsStore(),
    beatorajaSkinOverridesByType: new Map(),
    audioContext: () => undefined,
    gameplayView: () => undefined,
    selectView: () => undefined,
    setStatus: vi.fn(),
    refreshSelectRecords: vi.fn(),
    rememberHiSpeed: vi.fn(),
    reusePreviousArrangement: () => service.reusePreviousArrangement(guiState.judgeRuleset),
    clearArrangement: () => service.clearArrangement(),
    setPlayOptions: (changes: Parameters<PlayOptionsService['update']>[0]) => service.update(changes),
  } as unknown as OptionsDialogDeps);
  menu.scheduleSettingsSave = vi.fn();
  const dialog = document.createElement('dialog');
  const body = document.createElement('div');
  dialog.append(body);
  document.body.append(dialog);
  menu.gui = OptionFolder.dialog(dialog, body, 'Options');
  menu.layout = new OptionLayout(OPTIONS_LAYOUT, menu.gui, vi.fn());
  buildPlayOptionsFolder.call(menu);
  menu.gui.expanded = true;
  return { menu, guiState, service, dialog };
}

test('HS-FIX shows OFF once FLOATING HI-SPEED turned it off', () => {
  const { menu, guiState, service } = build({ hsFix: 'MAXBPM', floatingHiSpeed: false });
  expect(service.current.hsFix).toBe('MAXBPM');
  const floating = menu.floatingHiSpeedController!.element.querySelector<HTMLInputElement>('input')!;
  floating.click();
  expect(service.current).toMatchObject({ floatingHiSpeed: true, hsFix: 'OFF' });
  floating.click();
  expect(service.current).toMatchObject({ floatingHiSpeed: false, hsFix: 'OFF' });
  // What the menu shows and saves is what the next play takes.
  expect(guiState.hsFix).toBe(service.current.hsFix);
});

test('the lane options and seeds "Reuse previous arrangement" selects show in the menu', () => {
  const { guiState, service, dialog } = build({ judgeRuleset: 'beatoraja', random1P: 'OFF', randomSeed1P: '-1' });
  service.rememberArrangement('chart-a', {
    chart: { notes: [] },
    play: {
      mode: 'manual',
      autoScratch: { p1: false, p2: false },
      gauge: { p1: 'GROOVE' },
      rules: createReplayRules('beatoraja'),
      randomLane: { p1: 'MIRROR' },
      options: { randomSeed1P: '1234567' },
    },
  } as unknown as BeMusicReplay);
  const reuse = [...dialog.querySelectorAll('button')].find((button) =>
    /Reuse previous/.test(button.textContent ?? ''),
  )!;
  reuse.click();
  expect(service.current).toMatchObject({ random1P: 'MIRROR', randomSeed1P: '1234567' });
  // A play of another chart takes them too, so the menu has to show (and save) them.
  expect(service.arrangementFor('chart-b')).toBeUndefined();
  expect({ random1P: guiState.random1P, randomSeed1P: guiState.randomSeed1P }).toEqual({
    random1P: 'MIRROR',
    randomSeed1P: '1234567',
  });
});

test('a select screen’s ruleset control does what "Judgment windows" does, and nothing while a play locks it', () => {
  const { menu, guiState } = build({ judgeRuleset: 'lr2' });
  const { refreshSelectRecords } = (menu as unknown as { deps: OptionsDialogDeps }).deps;
  menu.setJudgeRuleset('beatoraja');
  expect(guiState.judgeRuleset).toBe('beatoraja');
  expect(menu.judgeRulesetController!.element.querySelector('select')!.selectedOptions[0]!.textContent).toBe(
    'beatoraja',
  );
  expect(refreshSelectRecords).toHaveBeenCalledOnce();
  expect(menu.scheduleSettingsSave).toHaveBeenCalled();
  menu.judgeRulesetController!.disabled = true;
  menu.setJudgeRuleset('lr2');
  expect(guiState.judgeRuleset).toBe('beatoraja');
});
