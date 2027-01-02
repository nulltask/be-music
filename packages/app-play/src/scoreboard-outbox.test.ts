import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import {
  REFUSED_FOR_GOOD,
  ScoreboardOutbox,
  type OutboxEntry,
  type OutboxStore,
  type ScoreboardOutboxOptions,
} from './scoreboard-outbox.ts';
import type { PlayStanding } from './scoreboard-submit-rule.ts';
import type { CourseScoreboardSubmission, ScoreboardSubmission } from './scoreboard.ts';
import { UNVERIFIED_OWNER } from './services/library-owner.ts';

const play = (name: string) =>
  ({ replay: { name }, playDocument: {}, chartDocument: {} }) as unknown as ScoreboardSubmission;
const course = {
  courseReplay: { name: 'course' },
  stages: [],
  stageCharts: [],
} as unknown as CourseScoreboardSubmission;

function memoryStore(): OutboxStore & { readonly kept: Map<string, unknown> } {
  const kept = new Map<string, unknown>();
  const bests = new Map<string, number>();
  return {
    kept,
    ids: async () => [...kept.keys()].sort(),
    read: async (id) => kept.get(id),
    write: async (id, entry) => void kept.set(id, structuredClone(entry)),
    remove: async (id) => void kept.delete(id),
    waitingAt: async ([owner, ruleset, board, chartFingerprint]) =>
      [...kept.values()].filter((entry) => {
        const { owner: ofOwner, standing } = entry as OutboxEntry;
        return (
          ofOwner === owner &&
          standing?.ruleset === ruleset &&
          standing.board === board &&
          standing.chartFingerprint === chartFingerprint
        );
      }),
    best: async (place) => bests.get(place.join()),
    raiseBest: async (place, exScore) =>
      void bests.set(place.join(), Math.max(exScore, bests.get(place.join()) ?? exScore)),
  };
}

/** Who is signed in; `undefined` for nobody. */
let user: string | undefined;
/** The answers of the Scoreboard, in order; the last one goes on. A status, a refusal by its code, or no connection. */
let answers: (number | string)[];
let clock: number;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** Whether the account service fails. */
let accountsDown: boolean;
/** What else the Scoreboard says of a play it takes. */
let verdict: object;
/** What the Scoreboard took, and for whom. */
let taken: string[];
let requests: number;

const received = async (init: RequestInit | undefined): Promise<string> => {
  const body = await new Response((init!.body as Blob).stream().pipeThrough(new DecompressionStream('gzip'))).json();
  return (body.replay ?? body.courseReplay).name;
};

beforeEach(() => {
  user = 'a';
  answers = [201];
  accountsDown = false;
  verdict = {};
  taken = [];
  requests = 0;
  // Each play ends at a time of its own.
  clock = 1_800_000_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => clock++);
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    if (path === '/api/auth/get-session') {
      if (answers[0] === 'unreachable') throw new TypeError('Failed to fetch');
      if (accountsDown) return new Response(null, { status: 503 });
      return Response.json(user === undefined ? null : { user: { id: user } });
    }
    requests++;
    const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
    if (answer === 'unreachable') throw new TypeError('Failed to fetch');
    if (typeof answer === 'string') return Response.json({ error: answer }, { status: 422 });
    if (answer === 201) taken.push(`${user}:${await received(init)}`);
    return Response.json(answer === 201 ? { scoreId: 's', results: [], ...verdict } : { error: `error-${answer}` }, {
      status: answer,
    });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function outbox(changes: Partial<ScoreboardOutboxOptions> = {}) {
  const store = memoryStore();
  const settledKept = vi.fn<ScoreboardOutboxOptions['settledKept']>();
  const warn = vi.fn<ScoreboardOutboxOptions['warn']>();
  const options = {
    store,
    owner: () => 'account-a',
    client: 'test/0',
    maySendKept: () => true,
    settledKept,
    warn,
    ...changes,
  };
  return { outbox: new ScoreboardOutbox(options), options, store, settledKept, warn };
}

describe('a play the Scoreboard answers for', () => {
  test('is not kept', async () => {
    const { outbox: box, store } = outbox();
    expect(await box.send('play', play('one'))).toMatchObject({ result: { status: 'accepted' }, kept: false });
    expect(store.kept.size).toBe(0);
  });

  test('is not kept when it is refused for good', async () => {
    answers = ['two-player'];
    const { outbox: box, store } = outbox();
    expect(await box.send('play', play('one'))).toMatchObject({ result: { error: 'two-player' }, kept: false });
    expect(store.kept.size).toBe(0);
  });
});

describe('a play the Scoreboard of today cannot read', () => {
  test.each(['invalid-replay', 'replay-chart-mismatch', 404, 422])(
    'is kept (%s) and taken by a later version',
    async (answer) => {
      answers = [answer];
      const { outbox: box, store, settledKept } = outbox();
      expect(await box.send('play', play('one'))).toMatchObject({ result: { status: 'failed' }, kept: true });
      expect(store.kept.size).toBe(1);
      answers = [201];
      clock += HOUR;
      await box.flush();
      expect(taken).toEqual(['a:one']);
      expect(settledKept.mock.calls).toEqual([[1, []]]);
      expect(store.kept.size).toBe(0);
    },
  );

  test('neither holds up the others nor is asked about every minute', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    answers = ['invalid-replay'];
    const { outbox: box, store, settledKept } = outbox();
    await box.send('play', play('unread'));
    // No timer runs for it.
    expect(vi.getTimerCount()).toBe(0);
    answers = ['unreachable'];
    await box.send('play', play('two'));
    answers = [201];
    await box.flush();
    expect(taken).toEqual(['a:two']);
    expect(store.kept.size).toBe(1);
    requests = 0;
    answers = ['invalid-replay'];
    for (let minute = 0; minute < 3 * 24 * 60; minute++) {
      clock += 60_000;
      await box.flush();
    }
    // At growing distances, up to a day.
    expect(requests).toBeGreaterThan(3);
    expect(requests).toBeLessThan(10);
    expect(vi.getTimerCount()).toBe(0);
    expect(settledKept.mock.calls).toEqual([[1, []]]);
  });

  test('is given up after a month, and the player is told once', async () => {
    answers = ['invalid-replay'];
    const { outbox: box, store, settledKept } = outbox();
    await box.send('play', play('one'));
    for (let day = 0; day < 29; day++) {
      clock += DAY;
      await box.flush();
    }
    expect(store.kept.size).toBe(1);
    expect(settledKept).not.toHaveBeenCalled();
    clock += DAY;
    await box.flush();
    await box.flush();
    expect(store.kept.size).toBe(0);
    expect(settledKept.mock.calls).toEqual([[0, ['invalid-replay']]]);
  });

  test('is tried once more after a month away before it is given up', async () => {
    answers = ['invalid-replay'];
    const { outbox: box } = outbox();
    await box.send('play', play('one'));
    clock += 90 * DAY;
    answers = [201];
    await box.flush();
    expect(taken).toEqual(['a:one']);
  });

  test('is asked about again when the clock was put back', async () => {
    answers = ['invalid-replay'];
    const { outbox: box } = outbox();
    await box.send('play', play('one'));
    clock -= 10 * DAY;
    answers = [201];
    await box.flush();
    expect(taken).toEqual(['a:one']);
  });

  test('is one whose refusal depends on how the Scoreboard reads or checks it', () => {
    const { paths } = JSON.parse(readFileSync(`${import.meta.dirname}/../../app-scoreboard/openapi.json`, 'utf8'));
    const codes = ['/scores', '/course-scores'].flatMap((path) =>
      ['400', '403', '409', '413', '415', '422'].flatMap(
        (status): string[] =>
          paths[path].post.responses[status].content['application/json'].schema.properties.error.enum,
      ),
    );
    for (const code of REFUSED_FOR_GOOD) expect(codes).toContain(code);
    // A refusal added to the Scoreboard belongs here, or in REFUSED_FOR_GOOD.
    expect(new Set(codes.filter((code) => !REFUSED_FOR_GOOD.has(code)))).toEqual(
      new Set([
        'aborted',
        'account-suspended',
        'chart-document-fingerprint-mismatch',
        'chart-document-not-a-document',
        'chart-document-required',
        'chart-play-options-mismatch',
        'course-carry-in-mismatch',
        'course-constraint-mismatch',
        'course-ruleset-mismatch',
        'course-stage-facts-mismatch',
        'empty-body',
        'expected-json',
        'invalid-encoding',
        'invalid-json',
        'invalid-replay',
        'invalid-submission',
        'nonstop-chart-mismatch',
        'nonstop-stage-mismatch',
        'play-document-fingerprint-mismatch',
        'play-document-not-a-document',
        'play-not-a-chart-outcome',
        'replay-chart-mismatch',
        'stage-chart-fingerprint-mismatch',
        'stage-chart-invalid',
        'stage-chart-required',
        'unsupported-encoding',
      ]),
    );
  });
});

describe('a play it does not answer for', () => {
  test.each(['unreachable', 401, 429, 500, 503] as const)('is kept (%s) and sent once', async (answer) => {
    answers = [answer];
    const { outbox: box, store, settledKept } = outbox();
    expect(await box.send('play', play('one'))).toMatchObject({ kept: true });
    expect(await box.send('course', course)).toMatchObject({ kept: true });
    expect(store.kept.size).toBe(2);
    answers = [201];
    await Promise.all([box.flush(), box.flush()]);
    await box.flush();
    expect(taken).toEqual(['a:one', 'a:course']);
    expect(settledKept.mock.calls).toEqual([[2, []]]);
    expect(store.kept.size).toBe(0);
  });

  test('is kept while the account service fails, which does not mean signed out', async () => {
    accountsDown = true;
    const { outbox: box } = outbox();
    const delivery = await box.send('play', play('one'));
    expect(delivery).toMatchObject({ kept: true });
    expect(delivery.result).toBeUndefined();
    await box.flush();
    expect(taken).toEqual([]);
    accountsDown = false;
    await box.flush();
    expect(taken).toEqual(['a:one']);
  });

  test('is sent by one of two tabs', async () => {
    answers = ['unreachable'];
    const first = outbox();
    await first.outbox.send('play', play('one'));
    answers = [201];
    const second = new ScoreboardOutbox(first.options);
    await Promise.all([first.outbox.flush(), second.flush()]);
    expect(taken).toEqual(['a:one']);
  });

  test('is struck off, and named, when the Scoreboard then refuses it', async () => {
    answers = ['unreachable'];
    const { outbox: box, store, settledKept } = outbox();
    await box.send('play', play('one'));
    answers = ['two-player'];
    await box.flush();
    expect(settledKept.mock.calls).toEqual([[0, ['two-player']]]);
    expect(store.kept.size).toBe(0);
  });

  test('does not hold up the others', async () => {
    answers = ['unreachable'];
    const { outbox: box, store } = outbox();
    for (const name of ['one', 'two']) await box.send('play', play(name));
    answers = [500, 201];
    await box.flush();
    expect(taken).toEqual(['a:two']);
    expect(store.kept.size).toBe(1);
  });

  test('waits a minute when the Scoreboard has taken enough for now', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    answers = ['unreachable'];
    const { outbox: box, store } = outbox();
    for (const name of ['one', 'two', 'three']) await box.send('play', play(name));
    answers = [201, 429, 201];
    requests = 0;
    await box.flush();
    expect(requests).toBe(2);
    expect(store.kept.size).toBe(2);
    await vi.advanceTimersByTimeAsync(60_000);
    vi.useRealTimers();
    await vi.waitFor(() => expect(store.kept.size).toBe(0));
    expect(taken).toEqual(['a:one', 'a:two', 'a:three']);
  });

  test('is only reported where nothing can be stored', async () => {
    answers = ['unreachable'];
    const { outbox: box, warn } = outbox({
      store: { ...memoryStore(), write: async () => Promise.reject(new Error('blocked')) },
    });
    expect(await box.send('play', play('one'))).toMatchObject({ kept: false });
    expect(warn).toHaveBeenCalledOnce();
    answers = [201];
    expect(await box.send('play', play('two'))).toMatchObject({ result: { status: 'accepted' }, kept: false });
  });
});

describe('the player of a kept play', () => {
  test('is the only one it is sent for', async () => {
    answers = ['unreachable'];
    const { outbox: box, store } = outbox();
    await box.send('play', play('one'));
    answers = [201];
    for (const other of ['b', undefined]) {
      user = other;
      await box.flush();
    }
    expect(taken).toEqual([]);
    expect(store.kept.size).toBe(1);
    user = 'a';
    await box.flush();
    expect(taken).toEqual(['a:one']);
  });

  test('is whoever is signed in next, for a page that could not tell', async () => {
    answers = ['unreachable'];
    const { outbox: box } = outbox({ owner: () => UNVERIFIED_OWNER });
    await box.send('play', play('one'));
    answers = [201];
    user = undefined;
    await box.flush();
    expect(taken).toEqual([]);
    user = 'b';
    await box.flush();
    expect(taken).toEqual(['b:one']);
  });

  test('has to be signed in: a guest’s play is not kept', async () => {
    user = undefined;
    const { outbox: box, store } = outbox({ owner: () => 'guest' });
    expect(await box.send('play', play('one'))).toMatchObject({ result: { error: 'sign-in-required' }, kept: false });
    expect(store.kept.size).toBe(0);
  });

  test('is not another account that signed in elsewhere', async () => {
    user = 'b';
    const { outbox: box } = outbox();
    expect(await box.send('play', play('one'))).toMatchObject({ kept: true });
    expect(taken).toEqual([]);
  });
});

test('kept plays wait while they may not be sent', async () => {
  answers = ['unreachable'];
  let may = false;
  const { outbox: box } = outbox({ maySendKept: () => may });
  await box.send('play', play('one'));
  answers = [201];
  await box.flush();
  expect(taken).toEqual([]);
  may = true;
  await box.flush();
  expect(taken).toEqual(['a:one']);
});

test('leaves alone what another version of the player wrote', async () => {
  const { outbox: box, store } = outbox();
  const later = { version: 1, kind: 'play', owner: 'account-a', submission: play('one') };
  store.kept.set('1', later);
  store.kept.set('2', { ...later, version: 0, kind: 'medley' });
  store.kept.set('3', { ...later, version: 0 });
  await box.flush();
  expect(taken).toEqual(['a:one']);
  expect([...store.kept.keys()]).toEqual(['1', '2']);
});

describe('the best the Scoreboard is known to have', () => {
  const at = (exScore: number, other: Partial<PlayStanding> = {}): PlayStanding => ({
    chartFingerprint: 'chart',
    ruleset: 'lr2',
    board: 'main',
    exScore,
    ...other,
  });

  test('is that of the plays it took, for the same chart, ruleset, board and player', async () => {
    const { outbox: box, options } = outbox();
    expect(await box.best(at(0))).toBeUndefined();
    await box.send('play', play('one'), at(200));
    await box.send('play', play('two'), at(150));
    expect(await box.best(at(0))).toBe(200);
    for (const other of [{ chartFingerprint: 'other' }, { ruleset: 'dx' }, { board: 'assisted' }] as const) {
      expect(await box.best(at(0, other))).toBeUndefined();
    }
    const otherPlayer = new ScoreboardOutbox({ ...options, owner: () => 'account-b' });
    expect(await otherPlayer.best(at(0))).toBeUndefined();
  });

  test('counts a play that waits, and forgets one that is refused in the end', async () => {
    answers = ['unreachable'];
    const { outbox: box } = outbox();
    await box.send('play', play('one'), at(200));
    expect(await box.best(at(0))).toBe(200);
    answers = ['two-player'];
    await box.flush();
    expect(await box.best(at(0))).toBeUndefined();
    answers = ['unreachable'];
    await box.send('play', play('two'), at(150));
    answers = [201];
    await box.flush();
    expect(await box.best(at(0))).toBe(150);
  });

  test('is not a play it refused or cannot read, nor one it keeps out of the ranking the player meant', async () => {
    const { outbox: box } = outbox();
    answers = ['two-player'];
    await box.send('play', play('one'), at(200));
    // It may never be taken, so it must not hold back a lower play that can be.
    answers = ['invalid-replay'];
    await box.send('play', play('unread'), at(200));
    expect(await box.best(at(0))).toBeUndefined();
    answers = [201];
    verdict = { unranked: 'tempo' };
    await box.send('play', play('two'), at(200));
    verdict = { results: [{ ruleset: 'lr2', outcome: 'truncated' }] };
    await box.send('play', play('three'), at(200));
    expect(await box.best(at(0))).toBeUndefined();
    verdict = { unranked: 'tempo' };
    await box.send('play', play('four'), at(200, { board: 'unranked' }));
    expect(await box.best(at(0, { board: 'unranked' }))).toBe(200);
  });

  test('is kept for the account a play of an unverified page went to', async () => {
    answers = ['unreachable'];
    const { outbox: box, options } = outbox({ owner: () => UNVERIFIED_OWNER });
    await box.send('play', play('one'), at(200));
    answers = [201];
    await box.flush();
    expect(await box.best(at(0))).toBeUndefined();
    expect(await new ScoreboardOutbox({ ...options, owner: () => 'account-a' }).best(at(0))).toBe(200);
  });

  test('is not known to a guest, nor where nothing can be stored', async () => {
    const guest = outbox({ owner: () => 'guest' }).outbox;
    await guest.send('play', play('one'), at(200));
    expect(await guest.best(at(0))).toBeUndefined();
    const blocked = async () => Promise.reject(new Error('blocked'));
    const { outbox: box } = outbox({
      store: { ...memoryStore(), write: blocked, best: blocked, waitingAt: blocked, raiseBest: blocked },
    });
    expect(await box.send('play', play('one'), at(200))).toMatchObject({ result: { status: 'accepted' } });
    expect(await box.best(at(0))).toBeUndefined();
  });
});
