import { NOTIFICATIONS_PATH, PUSH_PATH, PUSH_STATUS_PATH, SERVICE_WORKER_PATH } from '../src/paths.ts';

/** This browser's pushes from this service. */

const send = (path: string, method: 'POST' | 'PUT' | 'DELETE', body: unknown, signal?: AbortSignal) =>
  fetch(path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
    keepalive: true,
    ...(signal === undefined ? {} : { signal }),
  });

async function sendOK(...request: Parameters<typeof send>): Promise<Response> {
  const response = await send(...request);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

/** The bytes of the service's public key, which a page carries as base64url. */
export function decodeKey(key: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
}

const sameBytes = (a: ArrayBuffer | null | undefined, b: Uint8Array): boolean => {
  if (a === null || a === undefined || a.byteLength !== b.length) return false;
  return new Uint8Array(a).every((byte, index) => byte === b[index]);
};

/** `install`: Safari on iPhone and iPad takes pushes only for a page on the Home Screen. */
export type PushState = 'unsupported' | 'install' | 'denied' | 'off' | 'on';

const currentSubscription = async () =>
  (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription() ?? null;

/** Whether this browser gets the signed-in account's pushes, or can. */
export async function readPushState(publicKey: string): Promise<PushState> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
    return (navigator as { standalone?: boolean }).standalone === false ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const subscription = await currentSubscription();
  if (subscription === null || Notification.permission !== 'granted') return 'off';
  if (!sameBytes(subscription.options.applicationServerKey, decodeKey(publicKey))) return 'off';
  // The subscription may serve another account that signed in here before.
  const response = await sendOK(PUSH_STATUS_PATH, 'POST', { endpoint: subscription.endpoint });
  return ((await response.json()) as { subscribed: boolean }).subscribed ? 'on' : 'off';
}

/** Whether turning pushes on makes the browser ask: it does so until the person answers. */
export const asksForPermission = (): boolean => Notification.permission === 'default';

/** Calls `changed` when the person changes the permission in the browser's settings, until the returned stop. */
export function watchPermission(changed: () => void): () => void {
  let status: PermissionStatus | undefined;
  let stopped = false;
  // Without an answer here the page's own button still reads the permission again.
  void navigator.permissions?.query({ name: 'notifications' }).then(
    (answer) => {
      if (stopped) return;
      status = answer;
      status.addEventListener('change', changed);
    },
    () => {},
  );
  return () => {
    stopped = true;
    status?.removeEventListener('change', changed);
  };
}

/**
 * Asks for permission, from a click, and has the account's pushes come to this browser. `allowed` is called once the
 * browser allows them; `dismissed` is a question closed without an answer.
 */
export async function turnOnPush(
  publicKey: string,
  allowed?: () => void,
  kinds?: readonly string[],
): Promise<'on' | 'denied' | 'dismissed'> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'dismissed';
  allowed?.();
  await navigator.serviceWorker.register(SERVICE_WORKER_PATH);
  const { pushManager } = await navigator.serviceWorker.ready;
  const key = decodeKey(publicKey);
  let subscription = await pushManager.getSubscription();
  // A subscription belongs to the key it was made with.
  if (subscription !== null && !sameBytes(subscription.options.applicationServerKey, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await sendOK(PUSH_PATH, 'PUT', { ...subscription.toJSON(), kinds });
  return 'on';
}

/** Shows a notification made in this browser, which tells whether the device lets them appear. */
export async function showTrialNotification(title: string, body: string): Promise<void> {
  const registration = await navigator.serviceWorker.ready;
  await registration.showNotification(title, { body, tag: 'trial', data: { href: NOTIFICATIONS_PATH } });
}

/** Stops the pushes to this browser, here and on the service. */
export async function turnOffPush(): Promise<PushState> {
  const subscription = await currentSubscription();
  if (subscription !== null) {
    await sendOK(PUSH_PATH, 'DELETE', { endpoint: subscription.endpoint });
    await subscription.unsubscribe();
  }
  return 'off';
}

/** How long signing out waits for the pushes to stop. */
const SIGN_OUT_WAIT_MS = 1500;

/**
 * Stops the pushes before a sign-out, while the session can still tell the service, so the next person at this browser
 * gets none. Signing out goes on whatever happens here.
 */
export async function stopPushForSignOut(): Promise<void> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  const stop = async () => {
    const subscription = await currentSubscription();
    if (subscription === null) return;
    // Either one is enough to stop them.
    await Promise.allSettled([
      send(PUSH_PATH, 'DELETE', { endpoint: subscription.endpoint }, AbortSignal.timeout(SIGN_OUT_WAIT_MS)),
      subscription.unsubscribe(),
    ]);
  };
  await Promise.race([stop().catch(() => {}), new Promise((resolve) => setTimeout(resolve, SIGN_OUT_WAIT_MS))]);
}
