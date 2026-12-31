import { createReplayRules, type BeMusicReplay } from '@be-music/player-engine/replay';
import type { LibraryChart } from '@be-music/player-scene-model';
import { render, nothing } from 'lit';
import * as accountAPI from './account.ts';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import type { ScoreboardSubmitRule } from './scoreboard-submit-rule.ts';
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

  test('sends a play by the terms it started with, though the next play has started with others', () => {
    const settings = { submitToScoreboard: true, scoreboardSubmitRule: 'improved' as ScoreboardSubmitRule };
    const { panel } = panelReading(settings);
    panel.lockForPlay();
    const terms = panel.submitTerms;
    settings.submitToScoreboard = false;
    settings.scoreboardSubmitRule = 'always';
    panel.lockForPlay();
    expect(terms).toEqual({ submit: true, rule: 'improved' });
    expect(panel.submitTerms).toEqual({ submit: false, rule: 'always' });
    const replay = { chart: {}, play: { mode: 'auto', rules: createReplayRules('lr2') } } as unknown as BeMusicReplay;
    const chart = { chart: {}, chartPath: 'a.bms' } as LibraryChart;
    expect(panel.maybeSubmit(panel.submitTerms, replay, chart)).toBeUndefined();
    expect(panel.maybeSubmit(terms, replay, chart)).toBeTypeOf('function');
  });

  /** A panel over `settings`, whose account reads are answered by `session`. */
  function panelReading(settings: { submitToScoreboard: boolean; scoreboardSubmitRule: ScoreboardSubmitRule }) {
    vi.stubGlobal('document', { querySelector: () => null, documentElement: { lang: 'en' } });
    const session = vi.spyOn(accountAPI, 'readScoreboardAccount');
    const accountRead = vi.fn();
    const panel = new ScoreboardPanel({
      settings: () => settings,
      saveSettings: () => {},
      setStatus: () => {},
      warn: () => {},
      recorder: { name: 'be-music-web', version: '0', platform: 'web' },
      accountRead,
    });
    return { panel, session, accountRead };
  }
  const answer = (handle: string) => ({
    account: { handle, displayName: handle.toUpperCase(), anonymous: false, passkeys: 1 },
    reached: true,
  });

  test('a read that fails leaves the account as it was, and Submit as the player set it', async () => {
    const settings = { submitToScoreboard: false, scoreboardSubmitRule: 'improved' as const };
    const { panel, session, accountRead } = panelReading(settings);
    session.mockResolvedValue(answer('ann'));
    await panel.refreshAccount();
    expect(settings.submitToScoreboard).toBe(true);
    settings.submitToScoreboard = false;
    session.mockResolvedValue({ account: undefined, reached: false });
    await panel.refreshAccount();
    expect(panel.playerName).toBe('@ann');
    session.mockResolvedValue(answer('ann'));
    await panel.refreshAccount();
    expect(settings.submitToScoreboard).toBe(false);
    expect(accountRead.mock.calls.map(([account]) => account?.handle)).toEqual(['ann', 'ann']);
  });

  test('goes to sign in again only where it may, once the session cannot be renewed on the page', async () => {
    const { panel, session } = panelReading({ submitToScoreboard: false, scoreboardSubmitRule: 'improved' });
    const location = { pathname: '/', search: '?a', hash: '', assign: vi.fn(), reload: vi.fn() };
    vi.stubGlobal('location', location);
    const window = {};
    vi.stubGlobal('window', Object.assign(window, { top: window }));
    session.mockResolvedValue(answer('ann'));
    await panel.refreshAccount();
    session.mockResolvedValue({ account: undefined, reached: false, silentSignIn: true });
    // After a play: the result stays on screen.
    await panel.refreshAccount();
    expect(location.assign).not.toHaveBeenCalled();
    await panel.refreshAccount({ signInSilently: true });
    expect(location.assign).toHaveBeenCalledExactlyOnceWith('/api/auth/sign-in?automatic=1&returnTo=%2F%3Fa');
    expect(location.reload).not.toHaveBeenCalled();
    expect(panel.playerName).toBe('@ann');
  });

  test('shows the account asked for last, whichever answer comes last', async () => {
    const { panel, session } = panelReading({ submitToScoreboard: false, scoreboardSubmitRule: 'improved' });
    const answers: ((read: ReturnType<typeof answer>) => void)[] = [];
    session.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const reads = [panel.refreshAccount(), panel.refreshAccount()];
    answers[1]!(answer('bob'));
    await reads[1];
    answers[0]!(answer('ann'));
    await reads[0];
    expect(panel.playerName).toBe('@bob');
  });

  test('is signed out once the player signed out, though the account cannot be read after it', async () => {
    const { panel, session, accountRead } = panelReading({
      submitToScoreboard: false,
      scoreboardSubmitRule: 'improved',
    });
    session.mockResolvedValue(answer('ann'));
    await panel.refreshAccount();
    session.mockResolvedValue({ account: undefined, reached: false });
    vi.stubGlobal('fetch', async () => new Response(null, { status: 200 }));
    panel.signOut();
    await vi.waitFor(() => expect(session).toHaveBeenCalledTimes(2));
    expect(panel.playerName).toBeUndefined();
    expect(accountRead).toHaveBeenLastCalledWith(undefined);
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
