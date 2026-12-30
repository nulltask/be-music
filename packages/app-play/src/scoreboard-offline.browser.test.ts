import { computeChartFingerprint, computePlayFingerprint } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser/core';
import { type BeMusicReplay, createReplayRules } from '@be-music/player-engine/replay';
import type { LibraryChart } from '@be-music/player-scene-model';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { ScoreboardPanel } from './scoreboard-ui.ts';
import { setLibraryOwner, UNVERIFIED_OWNER } from './services/library-owner.ts';
import { createIndexedDBOutboxStore } from './services/scoreboard-outbox-database.ts';

const CHART_PATH = 'song/chart.bms';
const SOURCE = parseBMS('#BPM 150\n#00111:01010101');
const CHART = { chart: SOURCE, chartPath: CHART_PATH } as unknown as LibraryChart;

/** A play of {@link CHART}, told from the others by when its one key was pressed. */
function play(timeUs: number): BeMusicReplay {
  return {
    format: 'be-music-replay',
    version: '0.0.0',
    clock: { unit: 'us', origin: 'chart-zero' },
    chart: {
      sourceFormat: 'bms',
      laneMode: '7 KEY SP',
      lnMode: 1,
      judgeRank: {},
      notes: [],
      chartFingerprint: computeChartFingerprint(SOURCE, { chartPath: CHART_PATH }),
      playFingerprint: computePlayFingerprint(SOURCE, { chartPath: CHART_PATH }),
    },
    inputs: [{ timeUs, action: 'down', channels: ['11'], source: 0 }],
    play: {
      mode: 'manual',
      autoScratch: { p1: false, p2: false },
      rules: createReplayRules('lr2'),
      end: { reason: 'complete' },
      gauge: { p1: 'GROOVE' },
      inputSources: [{ id: 0, kind: 'key', device: 'keyboard', label: 'z' }],
    },
  } as unknown as BeMusicReplay;
}

/** The services behind the player's origin: a session and the Scoreboard, which can be out of reach. */
class Services {
  public reachable = true;
  public user: string | undefined = 'a';
  /** Answers to submissions wait for this. */
  public held: Promise<void> | undefined;
  public accountReads = 0;
  /** What each accepted request carried, by the time of its key press, and for whom. */
  public readonly received: { user: string; timeUs: number }[] = [];

  public readonly fetch = async (path: string, init?: RequestInit): Promise<Response> => {
    if (!this.reachable) throw new TypeError('Failed to fetch');
    if (path === '/api/auth/get-session') return Response.json(this.user ? { user: { id: this.user } } : null);
    if (path === '/api/v0/me') this.accountReads++;
    if (path === '/api/v0/me')
      return Response.json({ handle: this.user, displayName: '', anonymous: false, passkeys: 1 });
    if (path === '/api/v0/scores' && init?.method === 'POST') {
      const text = await new Response((init.body as Blob).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      this.received.push({ user: this.user!, timeUs: JSON.parse(text).replay.inputs[0].timeUs });
      await this.held;
      return Response.json({ scoreId: 's', results: [] }, { status: 201 });
    }
    return new Response(null, { status: 404 });
  };
}

let services: Services;
let best: number | undefined;
const control = { options: [], refresh: () => {}, on: () => control };

/** The Scoreboard part of a page just opened. */
function openPage(): ScoreboardPanel {
  const panel = new ScoreboardPanel({
    settings: () => ({ submitToScoreboard: true, scoreboardSubmitRule: 'improved' }),
    saveSettings: () => {},
    bestEXScore: () => best,
    setStatus: () => {},
    warn: () => {},
    recorder: { name: 'be-music-web', version: '0', platform: 'web' },
  });
  panel.buildFolder((() => ({ addElement: () => {}, addBinding: () => control })) as never);
  return panel;
}

/** Plays {@link CHART} from start to result, as the player does: the result updates the local best. */
function finishPlay(panel: ScoreboardPanel, timeUs: number, exScore: number): void {
  panel.lockForPlay(CHART);
  best = Math.max(best ?? 0, exScore);
  panel.unlock();
  panel.maybeSubmit(play(timeUs), CHART, exScore);
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 300));
const online = () => window.dispatchEvent(new Event('online'));
const store = createIndexedDBOutboxStore();
/** Takes the pages of a test off the window, as closing them does. */
let closePages: () => void;

beforeEach(async () => {
  for (const id of await store.ids()) await store.remove(id);
  const listen = vi.spyOn(window, 'addEventListener');
  closePages = () => {
    for (const [type, listener] of listen.mock.calls) window.removeEventListener(type, listener);
    listen.mockClear();
  };
  services = new Services();
  best = undefined;
  vi.stubGlobal('fetch', services.fetch);
  setLibraryOwner('account-a');
});

afterEach(() => {
  closePages();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setLibraryOwner(undefined);
});

test('a best set offline is sent once when the player is online again, and a lower play after it is not', async () => {
  const page = openPage();
  await settled();
  services.reachable = false;
  finishPlay(page, 1_000, 200);
  await settled();
  expect(services.received).toEqual([]);

  services.reachable = true;
  online();
  await vi.waitFor(() => expect(services.received).toEqual([{ user: 'a', timeUs: 1_000 }]));

  finishPlay(page, 2_000, 150);
  online();
  await settled();
  expect(services.received).toEqual([{ user: 'a', timeUs: 1_000 }]);
  expect(await store.ids()).toEqual([]);
});

test('a best set in a page opened offline is sent once by the pages opened after it', async () => {
  services.reachable = false;
  setLibraryOwner(UNVERIFIED_OWNER);
  finishPlay(openPage(), 1_000, 200);
  await settled();
  expect(await store.ids()).toHaveLength(1);
  closePages();

  services.reachable = true;
  setLibraryOwner('account-a');
  openPage();
  openPage();
  online();
  await settled();
  expect(services.received).toEqual([{ user: 'a', timeUs: 1_000 }]);
  expect(await store.ids()).toEqual([]);
});

test('kept plays wait for the end of the play that runs', async () => {
  const page = openPage();
  services.reachable = false;
  finishPlay(page, 1_000, 200);
  await settled();

  page.lockForPlay(CHART);
  services.reachable = true;
  online();
  await settled();
  expect(services.received).toEqual([]);
  page.unlock();
  await vi.waitFor(() => expect(services.received).toEqual([{ user: 'a', timeUs: 1_000 }]));
});

test('a kept play that arrives during the next play does not re-read the account, which may reload the page', async () => {
  const page = openPage();
  services.reachable = false;
  finishPlay(page, 1_000, 200);
  await settled();

  let answer!: () => void;
  services.held = new Promise((resolve) => (answer = resolve));
  services.reachable = true;
  online();
  await vi.waitFor(() => expect(services.received).toHaveLength(1));
  page.lockForPlay(CHART);
  const reads = services.accountReads;
  answer();
  await vi.waitFor(async () => expect(await store.ids()).toEqual([]));
  await settled();
  expect(services.accountReads).toBe(reads);
});

test('a play sent while online is not kept', async () => {
  finishPlay(openPage(), 1_000, 200);
  await vi.waitFor(() => expect(services.received).toEqual([{ user: 'a', timeUs: 1_000 }]));
  await vi.waitFor(async () => expect(await store.ids()).toEqual([]));
  online();
  await settled();
  expect(services.received).toHaveLength(1);
});
