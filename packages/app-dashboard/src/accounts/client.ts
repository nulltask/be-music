import {
  defineServiceUI,
  holdControls,
  showActivity,
  startAction,
  watchPageLoads,
  type BeMusicStatusElement,
} from '@be-music/service-web-theme/client';
import { clientMessages, describeClientError } from './client-messages.ts';
import { createAuthClient } from 'better-auth/client';
import { anonymousClient } from 'better-auth/client/plugins';
import { passkeyClient } from '@better-auth/passkey/client';
import { oauthProviderClient } from '@better-auth/oauth-provider/client';
import { oauthQueryExpired, repeatOAuthRequestPath } from './oauth-query.ts';
import { socialSignInToStart } from '@be-music/service-auth-client/social-sign-in';
// Handle redirects once here: a duplicate navigation can consume a single-use authorization code twice.
const auth = createAuthClient({
  disableDefaultFetchPlugins: true,
  plugins: [anonymousClient(), passkeyClient(), oauthProviderClient()],
});
// A locale choice alone is not a request to return to another service.
const query =
  location.pathname === '/sign-in' && new URLSearchParams(location.search).has('client_id')
    ? location.search.slice(1)
    : '';
defineServiceUI();
watchPageLoads();
const status = document.querySelector<BeMusicStatusElement>('#status')!;
const profileStatus = document.querySelector<BeMusicStatusElement>('#profile-status') ?? status;
const avatarStatus = document.querySelector<BeMusicStatusElement>('#avatar-status') ?? status;
const messages = clientMessages(document.documentElement.lang);

const welcome = document.querySelector<HTMLElement>('[data-welcome]');
/** The app's sign-in request the welcome returns to (`oauth_query`), kept from the sign-in page through the welcome. */
const welcomeQuery = welcome === null ? '' : (new URLSearchParams(location.search).get('oauth_query') ?? '');

/** Goes back to the app that asked for the sign-in (`oauthQuery`), or to `fallback` on this host. */
async function continueSignIn(oauthQuery: string, fallback: string): Promise<void> {
  if (!oauthQuery) {
    location.assign(fallback);
    return;
  }
  // The request ends after ten minutes, which a welcome can outlast.
  if (oauthQueryExpired(oauthQuery, Date.now())) {
    location.assign(repeatOAuthRequestPath(oauthQuery, { signedIn: true }));
    return;
  }
  const continued = await auth.$fetch<{ url?: string }>('/oauth2/continue', {
    method: 'POST',
    body: { selected: true, oauth_query: oauthQuery },
  });
  if (continued.data?.url) {
    location.assign(continued.data.url);
    return;
  }
  status.message = continued.error?.message ?? messages.continueFailed;
}

/** Whether the signed-in account has yet to see the welcome after signing up. */
async function needsWelcome(): Promise<boolean> {
  const response = await fetch('/api/profile');
  if (!response.ok) return false;
  return ((await response.json()) as { onboarded?: boolean }).onboarded === false;
}

async function done(result: unknown): Promise<void> {
  const value = result as { error?: { message?: string }; data?: { url?: string; redirect?: boolean } } | undefined;
  if (value?.error) {
    status.message = value.error.message ?? messages.requestFailed;
    return;
  }
  if (value?.data?.url) {
    // Signing in for an app answers with the app's return URL at once. A new account is welcomed first; the welcome
    // asks for a fresh return URL when it is done, and the one here goes unused.
    if (query && (await needsWelcome())) {
      location.assign(`/welcome?${new URLSearchParams({ oauth_query: query })}`);
      return;
    }
    location.assign(value.data.url);
    return;
  }
  // Refresh the last screen after linking so it shows the updated account and no guest controls.
  if (welcome !== null) {
    location.replace(welcomeReturnURL());
    return;
  }
  // A new account is welcomed first, before going back to the app (docs/services.md, "Welcome after sign-up").
  if (await needsWelcome()) {
    const params = new URLSearchParams(query ? { oauth_query: query } : { next: '/account' });
    location.assign(`/welcome?${params}`);
    return;
  }
  await continueSignIn(query, '/account');
}

/** Shows one step of the welcome; the last one records the welcome as done. */
function showWelcomeStep(step: string): void {
  for (const section of document.querySelectorAll<HTMLElement>('[data-welcome-step]')) {
    section.hidden = section.dataset.welcomeStep !== step;
  }
  document.querySelector<HTMLElement>(`[data-welcome-step="${step}"] h2`)?.focus();
  if (step === 'finish') void fetch('/api/profile/onboarded', { method: 'POST' });
}
document.addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>('button[data-action], button[data-auth-action]');
  if (!button) return;
  const action = button.dataset.authAction ?? button.dataset.action;
  // Signing in with a request that is over would fail: show the sign-in page again, with a new one.
  if (action !== 'sign-out' && oauthQueryExpired(query, Date.now())) {
    location.assign(repeatOAuthRequestPath(query, { signedIn: action === 'continue' }));
    return;
  }
  const finish = startAction(button);
  status.message = '';
  void (async () => {
    switch (action) {
      case 'remove-avatar':
        return saveProfile('/api/profile/avatar', { method: 'DELETE' });
      case 'guest':
        return done(await auth.signIn.anonymous());
      case 'passkey':
        return done(await auth.signIn.passkey());
      case 'passkey-start': {
        // A new account with a passkey: a guest account, kept at once by the passkey made for it.
        const started = (await auth.signIn.anonymous()) as { error?: { message?: string } } | undefined;
        if (started?.error) return done(started);
        const added = (await auth.passkey.addPasskey({ name: 'Be-Music' })) as { error?: unknown } | undefined;
        if (added?.error) {
          // The account exists without a way back in: the welcome says so, and offers to keep it.
          const params = new URLSearchParams(query ? { oauth_query: query } : { next: '/account' });
          params.set('error', 'passkey_not_created');
          location.assign(`/welcome?${params}`);
          return;
        }
        return done(undefined);
      }
      case 'welcome-finish': {
        await fetch('/api/profile/onboarded', { method: 'POST' });
        return continueSignIn(welcomeQuery, welcome?.dataset.welcomeNext ?? '/account');
      }
      case 'discord':
      case 'google':
        return done(await auth.signIn.social({ provider: action, callbackURL: '/account' }));
      case 'link-discord':
      case 'link-google': {
        // From the welcome, linking comes back to its last step, keeping where the welcome goes next.
        const back = welcome === null ? '/account' : welcomeReturnURL();
        return done(
          await auth.linkSocial({
            provider: action === 'link-discord' ? 'discord' : 'google',
            callbackURL: back,
            errorCallbackURL: back,
          }),
        );
      }
      case 'continue':
        return done(
          await auth.$fetch('/oauth2/continue', { method: 'POST', body: { selected: true, oauth_query: query } }),
        );
      case 'add-passkey':
        return done(await auth.passkey.addPasskey({ name: 'Be-Music' }));
      case 'sign-out':
        await auth.signOut();
        location.assign('/sign-in');
        return;
      case undefined:
    }
  })()
    .catch((error: unknown) => {
      if (action === 'remove-avatar') avatarStatus.message = error instanceof Error ? error.message : messages.tryAgain;
      else status.message = messages.tryAgain;
    })
    .finally(finish);
});

// Keep the signed request intact while switching between the two server-rendered panels.
const entryTabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-entry-tabs] [role="tab"]'));
for (const tab of entryTabs) {
  tab.addEventListener('click', () => {
    for (const other of entryTabs) {
      const selected = tab === other;
      other.ariaSelected = String(selected);
      other.tabIndex = selected ? 0 : -1;
      document.getElementById(other.getAttribute('aria-controls')!)!.hidden = !selected;
    }
    tab.focus();
  });
  tab.addEventListener('keydown', (event) => {
    const index = entryTabs.indexOf(tab);
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
        next = (index + 1) % entryTabs.length;
        break;
      case 'ArrowLeft':
        next = (index + entryTabs.length - 1) % entryTabs.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = entryTabs.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    entryTabs[next]!.click();
  });
}

document.documentElement.dataset.authReady = 'true';

/** Starts Google or Discord when this sign-in page was opened from that button on another service. */
function startRequestedProvider(): void {
  const requested = new URLSearchParams(location.search).get('sign_in_method');
  const button = Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-auth-action]')).find(
    (candidate) => candidate.dataset.authAction === requested && !candidate.closest('[hidden]'),
  );
  const method = socialSignInToStart({
    pathname: location.pathname,
    search: location.search,
    providerConfigured: button !== undefined,
  });
  if (method === undefined) return;
  const guard = `be-music.sign-in.${method}`;
  try {
    if (sessionStorage.getItem(guard) === location.search) return;
    sessionStorage.setItem(guard, location.search);
  } catch {
    // Private mode can reject storage. One attempt is still made.
  }
  button?.click();
}
startRequestedProvider();

async function saveProfile(path: string, init: RequestInit): Promise<void> {
  const response = await fetch(path, init);
  if (!response.ok) {
    const body = (await response.json()) as { error?: string };
    throw new Error(describeClientError(body.error, messages.profileFailed, messages));
  }
  if (welcome && path === '/api/profile/avatar') {
    // Replacing the document would discard the name and handle the player just entered.
    const { avatarURL } = (await response.json()) as { avatarURL: string };
    for (const image of document.querySelectorAll<HTMLImageElement>('.avatar img')) image.src = avatarURL;
    return;
  }
  location.reload();
}
document.querySelector<HTMLFormElement>('#profile-form')?.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  const data = new FormData(form);
  const finish = startAction(form.querySelector<HTMLButtonElement>('button')!);
  profileStatus.message = '';
  void saveProfile('/api/profile', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    // A guest's handle field is disabled, which leaves it out of the form's data.
    body: JSON.stringify({ handle: data.get('handle') ?? undefined, displayName: data.get('displayName') }),
  })
    .catch((error: Error) => {
      profileStatus.message = error.message;
    })
    .finally(finish);
});
document.querySelector<HTMLInputElement>('#avatar-input')?.addEventListener('change', (event) => {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const release = holdControls([input]);
  const hide = showActivity();
  // The label is what the player pressed: it looks like the button, and the field inside it is not seen.
  const label = input.closest('label');
  label?.setAttribute('data-pending', '');
  avatarStatus.message = '';
  void (async () => {
    const image = await createImageBitmap(file);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 256;
      const context = canvas.getContext('2d');
      if (!context) throw new Error(messages.cannotPrepare);
      const size = Math.min(image.width, image.height);
      context.drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 256, 256);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
      if (!blob) throw new Error(messages.cannotEncode);
      await saveProfile('/api/profile/avatar', { method: 'PUT', body: blob });
    } finally {
      image.close();
    }
  })()
    .catch((error: Error) => {
      avatarStatus.message = error.message;
    })
    .finally(() => {
      label?.removeAttribute('data-pending');
      // The same file can be chosen again after a failure.
      input.value = '';
      release();
      hide();
    });
});

/** The final welcome screen's URL, keeping where it goes next and the app's sign-in request. */
function welcomeReturnURL(): string {
  const params = new URLSearchParams(location.search);
  params.set('step', 'finish');
  params.delete('error');
  return `/welcome?${params}`;
}

function checkHandle(selector: string, statusSelector: string) {
  const handle = document.querySelector<HTMLInputElement>(selector);
  const handleStatus = document.querySelector<HTMLElement>(statusSelector);
  const hint = handleStatus?.textContent ?? '';
  const original = handle?.value ?? '';
  let checking: ReturnType<typeof setTimeout> | undefined;
  handle?.addEventListener('input', () => {
    clearTimeout(checking);
    if (!handleStatus) return;
    const value = handle.value;
    if (value === original) {
      handleStatus.textContent = hint;
      return;
    }
    handleStatus.textContent = messages.welcome.handleChecking;
    checking = setTimeout(() => {
      void fetch(`/api/profile/handle?${new URLSearchParams({ value })}`)
        .then((response) => response.json() as Promise<{ ok: boolean; reason?: keyof typeof messages.welcome.handle }>)
        .then((result) => {
          if (handle.value !== value) return;
          handleStatus.textContent = result.ok
            ? messages.welcome.handleFree
            : messages.welcome.handle[result.reason ?? 'format'];
        })
        .catch(() => {
          handleStatus.textContent = hint;
        });
    }, 300);
  });
}

checkHandle('#profile-handle', '#handle-status');

// The welcome: the steps move forward without reloading, and its handle is checked as it is typed.
if (welcome !== null) {
  const form = document.querySelector<HTMLFormElement>('#welcome-profile-form');
  const handle = form?.querySelector<HTMLInputElement>('#welcome-handle');
  const name = form?.querySelector<HTMLInputElement>('#welcome-display-name');
  const previewName = welcome.querySelector<HTMLOutputElement>('output[for="welcome-display-name"]');
  const previewHandle = welcome.querySelector<HTMLOutputElement>('output[for="welcome-handle"]');
  if (previewName && name) {
    name.addEventListener('input', () => {
      previewName.value = name.value.trim() || previewName.defaultValue;
    });
  }
  // A guest's welcome has no handle field.
  if (previewHandle && handle) {
    handle.addEventListener('input', () => {
      previewHandle.value = handle.value ? `@${handle.value.toLowerCase()}` : previewHandle.defaultValue;
    });
  }
  const initial = new URLSearchParams(location.search).get('step');
  if (initial === 'finish' || initial === 'keep') showWelcomeStep('finish');
  document.addEventListener('click', (event) => {
    const target = (event.target as Element).closest<HTMLButtonElement>('button[data-welcome-go]');
    if (target) {
      if (target.form === form) {
        if (previewName) previewName.value = previewName.defaultValue;
        if (previewHandle) previewHandle.value = previewHandle.defaultValue;
      }
      status.message = '';
      showWelcomeStep(target.dataset.welcomeGo ?? 'finish');
    }
  });
  const details = handle?.closest('details');
  const revealHandle = () => {
    if (!handle || !details) return;
    const focus = () => {
      handle.focus();
      handle.reportValidity();
    };
    if (details.open) return focus();
    requestAnimationFrame(() => requestAnimationFrame(focus));
    details.open = true;
  };
  handle?.addEventListener('invalid', (event) => {
    if (!details || details.open) return;
    // Wait until the browser can focus the newly revealed field before showing the validation message.
    event.preventDefault();
    revealHandle();
  });
  checkHandle('#welcome-handle', '#welcome-handle-status');
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const finish = startAction(form.querySelector<HTMLButtonElement>('button[type="submit"]')!);
    const entered = data.get('displayName');
    const displayName = typeof entered === 'string' ? entered.trim() : '';
    void fetch('/api/profile', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ handle: data.get('handle') ?? undefined, ...(displayName ? { displayName } : {}) }),
    })
      .then(async (response) => {
        if (!response.ok) {
          const body = (await response.json()) as { error?: string };
          if (['handle-taken', 'invalid-handle', 'handle-change-too-soon'].includes(body.error ?? '')) revealHandle();
          throw new Error(describeClientError(body.error, messages.profileFailed, messages));
        }
        status.message = '';
        showWelcomeStep(form.dataset.next ?? 'finish');
      })
      .catch((error: Error) => {
        status.message = error.message;
      })
      .finally(finish);
  });
}
