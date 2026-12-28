import { render, nothing } from 'lit';
import * as accountAPI from './account.ts';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { describeSubmittingClient, ScoreboardPanel } from './scoreboard-ui.ts';

// The dialogs and the templates need a DOM: the panel's settings are what is tested here.
vi.mock('lit', async (importOriginal) => ({ ...(await importOriginal<typeof import('lit')>()), render: vi.fn() }));

describe('describeSubmittingClient', () => {
  test('names the app, its version and its build', () => {
    expect(describeSubmittingClient({ name: 'be-music-web', version: '0.5.0', build: 'abc123', platform: 'web' })).toBe(
      'be-music-web/0.5.0 (build abc123)',
    );
    expect(describeSubmittingClient({ name: 'be-music-web', version: '0.5.0', platform: 'web' })).toBe(
      'be-music-web/0.5.0',
    );
  });
});

describe('ScoreboardPanel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test('only invites a confirmed signed-out player on the first result', async () => {
    const root = {};
    vi.stubGlobal('document', {
      querySelector: (selector: string) => (selector === '#result-ranking' ? root : null),
      documentElement: { lang: 'en' },
    });
    const session = vi.spyOn(accountAPI, 'readScoreboardAccount');
    const panel = new ScoreboardPanel({
      settings: () => ({ submitToScoreboard: false, scoreboardSubmitRule: 'improved' }),
      saveSettings: () => {},
      bestEXScore: () => undefined,
      setStatus: () => {},
      warn: () => {},
      recorder: { name: 'be-music-web', version: '0', platform: 'web' },
    });
    panel.setFirstResult(true);
    expect(render).toHaveBeenLastCalledWith(nothing, root);
    session.mockResolvedValue({ account: undefined, reached: false });
    await panel.refreshAccount();
    expect(render).toHaveBeenLastCalledWith(nothing, root);
    session.mockResolvedValue({ account: undefined, reached: true });
    await panel.refreshAccount();
    expect(render).toHaveBeenLastCalledWith(
      expect.objectContaining({ values: expect.arrayContaining(['Join the rankings']) }),
      root,
    );
    panel.setFirstResult(false);
    expect(render).toHaveBeenLastCalledWith(nothing, root);
    for (const anonymous of [true, false]) {
      session.mockResolvedValue({
        account: { handle: 'player', displayName: 'Player', anonymous, passkeys: 0 },
        reached: true,
      });
      await panel.refreshAccount();
      panel.setFirstResult(true);
      expect(render).toHaveBeenLastCalledWith(nothing, root);
    }
  });

  test("remembers the start card's Submit checkbox, and saves nothing on its own", () => {
    const listeners: (() => void)[] = [];
    const checkbox = {
      checked: false,
      addEventListener: (_: string, listener: () => void) => listeners.push(listener),
    };
    vi.stubGlobal('document', {
      querySelector: (selector: string) => (selector === '#start-submit' ? checkbox : null),
      createElement: () => ({}),
      documentElement: { lang: 'en' },
      addEventListener: () => {},
    });
    vi.stubGlobal('addEventListener', () => {});
    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('offline')));
    const control = { options: [], refresh: vi.fn(), on: () => control };
    const settings = { submitToScoreboard: true, scoreboardSubmitRule: 'improved' as const };
    const saved: boolean[] = [];
    const panel = new ScoreboardPanel({
      settings: () => settings,
      saveSettings: () => saved.push(settings.submitToScoreboard),
      bestEXScore: () => undefined,
      setStatus: () => {},
      warn: () => {},
      recorder: { name: 'be-music-web', version: '0', platform: 'web' },
    });
    panel.buildFolder((() => ({ addElement: () => {}, addBinding: () => control })) as never);
    expect(checkbox.checked).toBe(true);
    expect(saved).toEqual([]);
    for (const checked of [false, true]) {
      checkbox.checked = checked;
      for (const listener of listeners) listener();
    }
    expect(saved).toEqual([false, true]);
    expect(control.refresh).toHaveBeenCalledTimes(2);
  });
});
