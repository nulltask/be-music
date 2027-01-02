// What the player reads of the Scoreboard's answers, checked against the document the Scoreboard generates from the
// schemas its routes answer by (`packages/app-scoreboard/openapi.json`). The two are deployed apart and share no types,
// so a field renamed on one side alone fails here instead of leaving a folder empty.
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { readScoreboardAccount, type ScoreboardAccount } from './account.ts';
import { playerText, setPlayerLang } from './player-copy.ts';
import {
  fetchScoreboardRankingPage,
  fetchScoreboardRivalOrder,
  fetchScoreboardTopReplay,
  submitCourseToScoreboard,
  submitToScoreboard,
  type CourseScoreboardRulesetResult,
  type ScoreboardNotSimulated,
  type ScoreboardRulesetResult,
} from './scoreboard.ts';
import {
  fetchChartOffers,
  fetchChartSummaries,
  fetchNearCharts,
  fetchOvertaken,
  fetchRivalCharts,
  fetchRivals,
} from './services/scoreboard-lists.ts';
import {
  fetchLibraryReasons,
  fetchSubscriptions,
  putSubscription,
  type LibrarySubscription,
  type SubscriptionRequest,
} from './services/registry-library.ts';

interface Schema {
  readonly type?: string;
  readonly properties?: Readonly<Record<string, Schema>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: Schema;
  readonly items?: Schema;
  readonly anyOf?: readonly Schema[];
  readonly oneOf?: readonly Schema[];
  readonly enum?: readonly string[];
  readonly const?: string;
}

interface Operation {
  readonly responses: Readonly<Record<string, { readonly content?: Readonly<Record<string, { schema?: Schema }>> }>>;
}

const { paths } = JSON.parse(readFileSync(`${import.meta.dirname}/../../app-scoreboard/openapi.json`, 'utf8')) as {
  paths: Record<string, Record<string, Operation>>;
};

function answerSchema(route: string): Schema {
  const [method, path] = route.split(' ') as [string, string];
  const responses = paths[path]?.[method.toLowerCase()]?.responses;
  const schema = (responses?.[201] ?? responses?.[200])?.content?.['application/json']?.schema;
  if (schema === undefined) throw new Error(`The Scoreboard has no JSON answer to ${route}.`);
  return schema;
}

/** The chart every record by chart fingerprint has an entry of. */
const CHART = `bmfp0:${'1'.padStart(64, '0')}`;

/** Values of `schema`: with and without what it leaves optional, and one of each form it allows. */
function samplesOf(schema: Schema): unknown[] {
  const forms = schema.oneOf ?? schema.anyOf;
  if (forms !== undefined) return forms.flatMap(samplesOf);
  if (schema.const !== undefined) return [schema.const];
  if (schema.enum !== undefined) return [...schema.enum];
  if (schema.type === 'null') return [null];
  if (schema.type === 'boolean') return [true];
  if (schema.type === 'integer' || schema.type === 'number') return [7];
  if (schema.type === 'string') return ['text'];
  if (schema.type === 'array') return [samplesOf(schema.items!)];
  if (schema.type !== 'object') throw new Error(`No sample for ${JSON.stringify(schema)}`);
  if (schema.additionalProperties !== undefined) {
    return samplesOf(schema.additionalProperties).map((value) => ({ [CHART]: value }));
  }
  const fields = Object.entries(schema.properties ?? {}).map(([name, field]) => [name, samplesOf(field)] as const);
  const full = Object.fromEntries(fields.map(([name, values]) => [name, values[0]]));
  const required = Object.fromEntries(Object.entries(full).filter(([name]) => schema.required?.includes(name)));
  const variants = fields.flatMap(([name, values]) => values.slice(1).map((value) => ({ ...full, [name]: value })));
  return [full, ...(Object.keys(required).length < fields.length ? [required] : []), ...variants];
}

/** `value`, noting in `unknown` every field read that `schema` does not have. */
function watched(value: unknown, schema: Schema, path: string, unknown: Set<string>): unknown {
  if (typeof value !== 'object' || value === null) return value;
  const forms = (schema.oneOf ?? schema.anyOf ?? [schema]).filter(({ type }) => type !== 'null');
  // An object of another package's format, which the reader checks itself (a catalog entry).
  const open = ({ type, properties, additionalProperties }: Schema): boolean =>
    type === 'object' && additionalProperties === undefined && Object.keys(properties ?? {}).length === 0;
  if (forms.some(open)) return value;
  return new Proxy(value, {
    get(target, name) {
      const read: unknown = Reflect.get(target, name);
      // `then`: what `await` looks for.
      if (typeof name === 'symbol' || name === 'then' || (Array.isArray(target) && !/^\d+$/.test(name))) return read;
      const fields = forms.flatMap(
        (form) => form.items ?? form.additionalProperties ?? form.properties?.[name] ?? ([] as Schema[]),
      );
      const at = Array.isArray(target) ? `${path}[]` : `${path}.${name}`;
      if (fields.length === 0) unknown.add(at);
      return watched(read, fields.length === 1 ? fields[0]! : { anyOf: fields }, at, unknown);
    },
  });
}

/** Has `read` ask the Scoreboard, and answers `route` with `answer`; everything else is not found. */
async function reading<Result>(
  route: string,
  answer: unknown,
  read: (fetch: typeof globalThis.fetch) => Promise<Result>,
): Promise<{ result: Result; unknown: string[] }> {
  const [method, path] = route.split(' ') as [string, string];
  const pattern = new RegExp(`^/api/v0${path.replaceAll(/\{\w+\}/g, '[^/]+')}$`);
  const unknown = new Set<string>();
  const asked = vi.fn();
  const fetch = (async (input: string, init?: RequestInit) => {
    const { pathname } = new URL(input, 'http://localhost');
    if (pathname === '/api/auth/get-session') return Response.json({ user: { id: 'me' } });
    if (!pattern.test(pathname)) return new Response(null, { status: 404 });
    if ((init?.method ?? 'GET') !== method) {
      // A change of a subscription reads it first.
      return init?.method === 'GET' ? Response.json(fullAnswer(`GET ${path}`)) : new Response(null, { status: 404 });
    }
    asked();
    return Object.assign(new Response(), { json: async () => watched(answer, answerSchema(route), '', unknown) });
  }) as typeof globalThis.fetch;
  const result = await read(fetch);
  expect(asked, `${route} was asked for`).toHaveBeenCalled();
  return { result, unknown: [...unknown] };
}

/** The first sample of `route`'s answer: every field there is, and in its lists each form of an item. */
const fullAnswer = (route: string): Record<string, any> => samplesOf(answerSchema(route))[0] as Record<string, any>;

const uuid = (n: number): string => `018bcfe5-6800-7000-8000-${String(n).padStart(12, '0')}`;
const page = { ruleset: 'lr2', cursor: undefined } as const;
const target: SubscriptionRequest = { type: 'artist', id: uuid(1) };

/** Every route whose answer the player reads field by field, and how much of a full answer it makes something of. */
const READERS: Record<string, (fetch: typeof globalThis.fetch, answer: Record<string, any>) => Promise<void>> = {
  'GET /me/rivals': async (fetch, { rivals }) => {
    expect(await fetchRivals({ fetch })).toHaveLength(rivals.length);
    expect(await fetchScoreboardRivalOrder({ fetch })).toHaveLength(rivals.length);
  },
  'GET /me/rivals/{handle}/charts': async (fetch, { items }) => {
    const read = await fetchRivalCharts({ ...page, handle: 'a', view: 'recent' }, { fetch });
    expect(read.items).toHaveLength(items.length);
    expect(read.nextCursor).toBe('text');
    expect(read.items[0]).toEqual({
      chartFingerprint: 'text',
      title: 'text',
      noteCount: 7,
      judgmentCount: 7,
      mine: { exScore: 7, clearLamp: 7 },
      rival: { displayName: 'text', exScore: 7, clearLamp: 7 },
      at: 7,
    });
  },
  'GET /library/subscriptions': async (fetch, { items }) => {
    expect(await fetchSubscriptions(fetch)).toEqual({ ok: true, value: items });
  },
  // Each kind the Registry has gives a reason, so one the player does not know is missing here.
  'GET /library/contains': async (fetch, { reasons }) => {
    expect(await fetchLibraryReasons(target, fetch)).toEqual({ ok: true, value: reasons });
  },
  'GET /library/subscriptions/{type}/{id}': async (fetch) => {
    // The revision goes back with the change; the change itself is another route's.
    const sent = vi.fn();
    await putSubscription(target, (async (input: string, init?: RequestInit) => {
      if (init?.method === 'PUT') sent(new Headers(init.headers).get('be-music-subscription-revision'));
      return fetch(input, init);
    }) as typeof globalThis.fetch);
    expect(sent).toHaveBeenCalledExactlyOnceWith('7');
  },
  'GET /me/overtaken': async (fetch, { items }) => {
    expect((await fetchOvertaken(page, { fetch })).items).toHaveLength(items.length);
  },
  'GET /me/near': async (fetch, { items }) => {
    const read = await fetchNearCharts(page, { fetch });
    expect(read.items).toHaveLength(items.length);
    expect(new Set(read.items.map(({ near }) => near.kind))).toEqual(new Set(['clear', 'rank']));
  },
  'POST /charts/offers': async (fetch, { offers }) => {
    offers[CHART] = {
      issuer: 'https://registry.example',
      entry: {
        releaseId: uuid(1),
        distributionId: uuid(2),
        trackId: uuid(3),
        publisher: { id: uuid(4), name: 'Publisher', kind: 'artist' },
        title: 'Song',
        artist: 'Artist',
        manifestURL: `https://registry.example/v0/releases/${uuid(1)}/manifest`,
        manifestDigest: 'a'.repeat(64),
        charts: [
          {
            chartId: uuid(5),
            format: 'bms',
            title: 'Chart',
            sourcePath: 'song/a.bms',
            sha256: 'a'.repeat(64),
            md5: 'b'.repeat(32),
            chartFingerprint: CHART,
            mode: '7',
            requiredCapabilities: ['bms'],
          },
        ],
      },
    };
    expect([...(await fetchChartOffers([CHART], { fetch }))!.keys()]).toEqual([CHART]);
  },
  'POST /charts/summaries': async (fetch) => {
    const read = await fetchChartSummaries({ ruleset: 'lr2', chartFingerprints: [CHART] }, { fetch });
    expect(read.get(CHART)).toEqual({
      players: 7,
      clearedPlayers: 7,
      fullComboPlayers: 7,
      myRank: 7,
      rivals: [{ handle: 'text', displayName: 'text', exScore: 7, clearLamp: 7 }],
    });
  },
  'GET /charts/{chartFingerprint}/scoreboard': async (fetch, { entries }) => {
    expect(await fetchScoreboardRankingPage('bmfp0:chart', 'lr2', 0, 100, { fetch })).toEqual({
      exScores: entries.map(() => 7),
      handles: entries.map(() => 'text'),
      players: 7,
    });
    const log = vi.fn();
    await fetchScoreboardTopReplay('bmfp0:chart', 'lr2', { fetch, log });
    expect(log).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('the replay of score text is'));
  },
};

/** Every field of `Answer`, which the compiler keeps complete. */
type Fields<Answer> = Record<keyof Required<Answer>, true>;

const RESULT = {
  ruleset: true,
  exScore: true,
  clearLamp: true,
  missCount: true,
  rank: true,
  players: true,
  improved: true,
  outcome: true,
} satisfies Fields<ScoreboardRulesetResult>;
const SUBSCRIPTION = {
  type: true,
  id: true,
  name: true,
  catalogURL: true,
  subscribedAt: true,
} satisfies Fields<LibrarySubscription>;
const NOT_SIMULATED = { ruleset: true, reason: true } satisfies Fields<ScoreboardNotSimulated>;

type Accepted<Submit extends (...args: never[]) => Promise<{ status: string }>> = Omit<
  Exclude<Awaited<ReturnType<Submit>>, { status: 'failed' }>,
  'status'
>;

/** Every route whose answer the player takes whole as a type of its own, with the fields of that type by where they are. */
const TYPED: Record<string, Record<string, Record<string, true>>> = {
  'GET /me': {
    '': {
      handle: true,
      displayName: true,
      anonymous: true,
      passkeys: true,
      avatarUrl: true,
    } satisfies Fields<ScoreboardAccount>,
  },
  'GET /library/subscriptions': { items: SUBSCRIPTION },
  'PUT /library/subscriptions/{type}/{id}': { '': SUBSCRIPTION },
  'POST /scores': {
    '': { scoreId: true, results: true, notSimulated: true, unranked: true } satisfies Fields<
      Accepted<typeof submitToScoreboard>
    >,
    results: RESULT,
    notSimulated: NOT_SIMULATED,
    'results.improved': { exScore: true, lamp: true, missCount: true } satisfies Fields<
      ScoreboardRulesetResult['improved']
    >,
  },
  'POST /course-scores': {
    '': { courseScoreId: true, results: true, notSimulated: true, unranked: true } satisfies Fields<
      Accepted<typeof submitCourseToScoreboard>
    >,
    results: { ...RESULT, stagesPlayed: true, trophy: true } satisfies Fields<CourseScoreboardRulesetResult>,
    notSimulated: NOT_SIMULATED,
  },
};

/** Not JSON: replay files, which `parseReplay` and `parseCourseReplay` check. */
const REPLAYS = ['GET /scores/{id}/replay', 'GET /course-scores/{id}/replay'];

function fieldsAt(schema: Schema, path: string): string[] {
  const found = path === '' ? schema : path.split('.').reduce(fieldAt, schema);
  return Object.keys((found.items ?? found).properties ?? {});
}

const fieldAt = (schema: Schema, name: string): Schema => (schema.items ?? schema).properties?.[name] ?? {};

describe('the Scoreboard’s answers, by its OpenAPI document', () => {
  afterEach(() => setPlayerLang('en'));

  test.each(Object.entries(READERS))('reads %s, and no field it does not have', async (route, read) => {
    const answer = fullAnswer(route);
    const { unknown } = await reading(route, answer, (fetch) => read(fetch, answer));
    expect(unknown).toEqual([]);
  });

  test.each(Object.entries(TYPED))('has every field %s is taken to have', (route, types) => {
    for (const [path, fields] of Object.entries(types)) {
      expect(fieldsAt(answerSchema(route), path), `${route} ${path}`).toEqual(
        expect.arrayContaining(Object.keys(fields)),
      );
    }
  });

  test('takes the account from the answer as it came', async () => {
    const answer = fullAnswer('GET /me');
    const { result } = await reading('GET /me', answer, (fetch) => readScoreboardAccount(fetch));
    expect(result).toMatchObject({ reached: true, account: answer });
  });

  test('covers every route the player asks the Scoreboard for', () => {
    const asked = new Set<string>();
    for (const file of readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
      const source = readFileSync(`${import.meta.dirname}/${file}`, 'utf8');
      for (const [, path] of source.matchAll(/['"`]\/api\/v0(\/(?:\$\{[^}]*\}|[^'"`?$])*)/g)) {
        asked.add(path!.replaceAll(/\$\{[^}]*\}/g, '{}'));
      }
    }
    const covered = [...Object.keys(READERS), ...Object.keys(TYPED), ...REPLAYS].map((route) =>
      route.split(' ')[1]!.replaceAll(/\{\w+\}/g, '{}'),
    );
    expect([...asked].sort()).toEqual([...new Set(covered)].sort());
  });

  test.each(['en', 'ja'] as const)('has a text for every reason not to rank a play (%s)', (lang) => {
    setPlayerLang(lang);
    const texts = Object.keys(playerText().lb.unranked);
    const reasons = ['POST /scores', 'POST /course-scores'].flatMap(
      (route) => answerSchema(route).properties!.unranked!.enum!,
    );
    expect(texts).toEqual(expect.arrayContaining(reasons));
  });
});
