import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { offersPush, putOffPush } from './invitation.ts';
import { asksForPermission, readPushState, turnOffPush, turnOnPush } from './push.ts';

const KEY = 'AQID';
let permission: NotificationPermission;
let answer: NotificationPermission;
let subscription: { endpoint: string; options: object; toJSON(): object; unsubscribe(): Promise<boolean> } | null;
let requests: string[];
let stored: Map<string, string>;

beforeEach(() => {
  permission = 'default';
  answer = 'granted';
  subscription = null;
  requests = [];
  stored = new Map();
  const made = {
    endpoint: 'https://push.example/1',
    options: { applicationServerKey: new Uint8Array([1, 2, 3]).buffer },
    toJSON: () => ({ endpoint: 'https://push.example/1' }),
    unsubscribe: async () => {
      subscription = null;
      return true;
    },
  };
  const registration = {
    pushManager: { getSubscription: async () => subscription, subscribe: async () => (subscription = made) },
  };
  const Notification = {
    get permission() {
      return permission;
    },
    requestPermission: async () => (permission = answer),
  };
  vi.stubGlobal('window', { PushManager: {}, Notification });
  vi.stubGlobal('PushManager', {});
  vi.stubGlobal('Notification', Notification);
  vi.stubGlobal('navigator', {
    serviceWorker: {
      getRegistration: async () => registration,
      register: async () => registration,
      ready: Promise.resolve(registration),
    },
  });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  });
  vi.stubGlobal('fetch', async (path: string, { method }: RequestInit) => {
    requests.push(`${method} ${path}`);
    return Response.json({ subscribed: true });
  });
});
afterEach(() => vi.unstubAllGlobals());

test('allowing the question subscribes the browser, and it can stop again', async () => {
  const allowed = vi.fn();
  expect(await readPushState(KEY)).toBe('off');
  expect(asksForPermission()).toBe(true);
  expect(await turnOnPush(KEY, allowed)).toBe('on');
  expect(allowed).toHaveBeenCalledOnce();
  expect(asksForPermission()).toBe(false);
  expect(await readPushState(KEY)).toBe('on');
  expect(await turnOffPush()).toBe('off');
  expect(await readPushState(KEY)).toBe('off');
  expect(requests).toEqual([
    'PUT /notifications/push',
    'POST /notifications/push/status',
    'DELETE /notifications/push',
  ]);
});

test.each([
  ['default', 'dismissed', 'off'],
  ['denied', 'denied', 'denied'],
] as const)('a question answered with %s is %s and subscribes nothing', async (given, result, state) => {
  answer = given;
  const allowed = vi.fn();
  expect(await turnOnPush(KEY, allowed, ['a'])).toBe(result);
  expect(allowed).not.toHaveBeenCalled();
  expect(await readPushState(KEY)).toBe(state);
  expect(requests).toEqual([]);
});

test('the bell invites until the person or the browser has answered', () => {
  expect(offersPush()).toBe(true);
  permission = 'denied';
  expect(offersPush()).toBe(false);
  permission = 'default';
  putOffPush();
  expect(offersPush()).toBe(false);
});

test('the bell invites on iPhone and iPad outside the Home Screen, and not where pushes do not exist', () => {
  vi.stubGlobal('PushManager', undefined);
  Reflect.deleteProperty(globalThis, 'PushManager');
  expect(offersPush()).toBe(false);
  vi.stubGlobal('navigator', { standalone: false });
  expect(offersPush()).toBe(true);
});

test('turning on push sends the selected kinds with the subscription in one request', async () => {
  const send = vi.fn(async (_path: string, _init: RequestInit) => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', send);
  expect(await turnOnPush(KEY, undefined, ['b'])).toBe('on');
  expect(send).toHaveBeenCalledOnce();
  const [path, init] = send.mock.calls[0]!;
  expect([path, init.method]).toEqual(['/notifications/push', 'PUT']);
  if (typeof init.body !== 'string') throw new Error('Expected a JSON body');
  expect(JSON.parse(init.body)).toEqual({ endpoint: 'https://push.example/1', kinds: ['b'] });
});
