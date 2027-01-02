/** The bell's invitation to pushes, which one "Not now" ends for this browser. */

const PUT_OFF_KEY = 'be-music-push-invitation';

/** A store that refuses (blocked site data) counts as put off: an invitation that cannot be ended is not shown. */
function wasPutOff(): boolean {
  try {
    return localStorage.getItem(PUT_OFF_KEY) !== null;
  } catch {
    return true;
  }
}

/** Whether to tell this person that this browser can get pushes: they never answered, neither here nor the browser. */
export function offersPush(): boolean {
  const possible =
    'Notification' in globalThis && 'PushManager' in globalThis
      ? Notification.permission === 'default'
      : // Safari on iPhone and iPad offers pushes once the site is on the Home Screen.
        (navigator as { standalone?: boolean }).standalone === false;
  return possible && !wasPutOff();
}

export function putOffPush(): void {
  try {
    localStorage.setItem(PUT_OFF_KEY, 'later');
  } catch {
    // Without a store it is not shown in the first place.
  }
}
