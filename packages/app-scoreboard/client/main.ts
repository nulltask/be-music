import { normalizeHandle, normalizeDisplayName } from '../src/profile-validation.ts';
import { html, render } from 'lit';
import './references.ts';
import { defineServiceUI, type BeMusicStatusElement } from '@be-music/service-web-theme/client';
/**
 * The Scoreboard pages' client script, bundled by scripts/build-client.ts into src/pages/client.generated.ts. It wires
 * what needs the browser: passkey sign-in and sign-out in the header, the settings page (profile form, icon upload,
 * passkey creation), and htmx, which updates a page in place when a filter changes or an action is done
 * (src/pages/partial-swap.ts). The pages work without it, minus these actions.
 */
import { accountSignInPath } from '@be-music/service-auth-client/social-sign-in';
import htmx from 'htmx.org';
import type { CourseCardData } from '../src/pages/course-card-data.ts';
import { PARTIAL_SELECT_OOB, PARTIAL_SWAP, PARTIAL_TARGET } from '../src/pages/partial-swap.ts';
import type { ScoreCardData } from '../src/pages/score-card-data.ts';
import { drawCourseCard } from './course-card.ts';
import { clientMessages } from './messages.ts';
import { centerSquare, describeAccountError } from './profile.ts';
import { CARD_HEIGHT, CARD_WIDTH, drawScoreCard } from './score-card.ts';

defineServiceUI();

const AVATAR_SIZE = 256;
/** Messages in the page's language. */
const t = clientMessages(document.documentElement.lang);
/** The server's limit for a share card (src/cards.ts). */
const CARD_UPLOAD_LIMIT = 512 * 1024;

/** Shows a message in the element `selector` names (the header status line by default), or clears it. */
function say(message: string | undefined, selector: string | BeMusicStatusElement = '[data-account-status]'): void {
  const target = typeof selector === 'string' ? document.querySelector<BeMusicStatusElement>(selector) : selector;
  if (target === null) return;
  target.message = message;
  target.state = undefined;
  target.detail = undefined;
  target.hidden = message === undefined;
}

/**
 * Loads the page in view again and updates it in place, as a filter switch does: after an action that changes what the
 * page shows (signing out, hiding a play, saving the profile). A full reload is the fallback (the htmx:error listener).
 */
async function refresh(): Promise<void> {
  await htmx.ajax('GET', location.pathname + location.search, {
    target: PARTIAL_TARGET,
    select: PARTIAL_TARGET,
    swap: PARTIAL_SWAP,
    selectOOB: PARTIAL_SELECT_OOB,
  });
}

/**
 * A partial update that fails (the network, a swap error) falls back to opening the page the plain way. A request that
 * a newer one replaced (`hx-sync`) is aborted on purpose and left alone.
 */
document.addEventListener('htmx:error', (event) => {
  const { ctx, error } = (
    event as CustomEvent<{ ctx?: { request?: { method?: string; action?: string } }; error?: unknown }>
  ).detail;
  if (error instanceof DOMException && error.name === 'AbortError') return;
  const request = ctx?.request;
  if (request?.method !== 'GET' || request.action === undefined) return;
  location.assign(request.action);
});

/** A choice in a header menu (the ruleset) closes the menu as its update starts; the morph would keep it open. */
document.addEventListener('htmx:before:request', (event) => {
  const menu = event.target instanceof Element ? event.target.closest<HTMLElement>('[popover]') : null;
  if (menu?.matches(':popover-open')) menu.hidePopover();
});

class RequestFailure extends Error {
  readonly explanation: string;
  constructor(explanation: string, diagnostic: string) {
    super(diagnostic);
    this.explanation = explanation;
  }
}

async function request(path: string, init: RequestInit) {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch (error) {
    throw new RequestFailure(t.errors.network, error instanceof Error ? error.message : 'Network error');
  }
  if (response.status >= 500) throw new RequestFailure(t.errors.server, `HTTP ${response.status}`);
  return response;
}

function unexpected(error: unknown, target: string | BeMusicStatusElement = '[data-account-status]') {
  renderFeedback(target, error instanceof RequestFailure ? error.explanation : t.errors.unknown, 'error', error);
}

async function callAccountAPI(
  path: string,
  init: RequestInit,
): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
  const response = await request(path, { credentials: 'same-origin', ...init });
  if (response.ok) return { ok: true };
  const body = (await response.json().catch(() => ({}))) as { error?: string; detail?: string };
  const code = body.error ?? `http-${response.status}`;
  return { ok: false, code, message: describeAccountError(code, body.detail, t) };
}

/** This page, so Accounts sends the player back here after sign-in. */
function returnHere(): string {
  return `${location.pathname}${location.search}`;
}

/** Opens one account dialog and closes any other that is already up. */
function openAccountDialog(id: string): void {
  for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) dialog.close();
  const dialog = document.getElementById(id);
  if (dialog instanceof HTMLDialogElement && !dialog.open) dialog.showModal();
}

async function confirmBlock(name: string): Promise<boolean> {
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog';
  dialog.setAttribute('aria-labelledby', 'block-title');
  dialog.setAttribute('aria-describedby', 'block-description');
  render(
    html`<div>
      <header>
        <h2 id="block-title" class="break-all">${t.blockTitle(name)}</h2>
        <p id="block-description">${t.blockDescription}</p>
      </header>
      <footer>
        <button class="btn" data-variant="outline" type="button" autofocus @click=${() => dialog.close()}>
          ${t.blockCancel}
        </button>
        <button class="btn" data-variant="destructive" type="button" @click=${() => dialog.close('block')}>
          ${t.blockConfirm}
        </button>
      </footer>
    </div>`,
    dialog,
  );
  document.body.append(dialog);
  try {
    dialog.showModal();
    await new Promise<void>((resolve) => dialog.addEventListener('close', () => resolve(), { once: true }));
    return dialog.returnValue === 'block';
  } finally {
    dialog.remove();
  }
}

const actions: Record<string, (button: HTMLButtonElement) => Promise<void>> = {
  async 'sign-in'() {
    location.assign(accountSignInPath(returnHere()));
  },
  async 'sign-in-google'() {
    location.assign(accountSignInPath(returnHere(), 'google'));
  },
  async 'sign-in-discord'() {
    location.assign(accountSignInPath(returnHere(), 'discord'));
  },
  async 'open-guest-sign-out'() {
    openAccountDialog('guest-sign-out');
  },
  async 'sign-out'() {
    const response = await request('/api/auth/sign-out', { method: 'POST' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    await refresh();
  },
  async 'open-sign-in'() {
    openAccountDialog('sign-in');
  },
  async 'sign-up'() {
    location.assign(accountSignInPath('/settings'));
  },
  async 'open-sign-up'() {
    openAccountDialog('sign-up');
  },
  async 'sign-up-google'() {
    location.assign(accountSignInPath('/settings', 'google'));
  },
  async 'sign-up-discord'() {
    location.assign(accountSignInPath('/settings', 'discord'));
  },
  async 'close-dialogs'() {
    for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) dialog.close();
  },
  async 'create-passkey'() {
    location.assign('/api/auth/manage');
  },
  async 'hide-score'(button) {
    await setScoreHidden(button, true);
  },
  async 'show-score'(button) {
    await setScoreHidden(button, false);
  },
  async 'add-rival'(button) {
    await changeRival(button, 'rivals', 'PUT');
  },
  async 'remove-rival'(button) {
    await changeRival(button, 'rivals', 'DELETE');
  },
  async 'block-player'(button) {
    const name = button.dataset.blockName || button.dataset.playerHandle;
    if (name && (await confirmBlock(name))) await changeRival(button, 'blocks', 'PUT');
  },
  async 'unblock-player'(button) {
    await changeRival(button, 'blocks', 'DELETE');
  },
  async 'join-event'(button) {
    await changeEvent(button, 'PUT', '/entry');
  },
  async 'leave-event'(button) {
    await changeEvent(button, 'DELETE', '/entry');
  },
  async 'delete-event'(button) {
    if (!confirm(t.confirmDeleteEvent)) return;
    if (await changeEvent(button, 'DELETE', '', false)) location.assign('/events');
  },
  async 'reorder-rivals'(button) {
    const order = JSON.parse(button.dataset.rivalOrder ?? 'null') as unknown;
    if (!Array.isArray(order)) return;
    await patchRivals(button, { order });
  },
  async 'allow-rivals'(button) {
    await patchRivals(button, { allowRivals: true });
  },
  async 'open-stop-rivals'() {
    openAccountDialog('stop-rivals');
  },
  async 'disallow-rivals'(button) {
    const dialog = button.closest('dialog');
    if (!dialog?.open) return;
    dialog.close();
    const trigger = document.querySelector<HTMLButtonElement>('[data-account-action="open-stop-rivals"]');
    if (trigger) await patchRivals(trigger, { allowRivals: false });
  },
  async 'remove-avatar'(button) {
    await updateAvatar(button);
  },
};

/** Hides the play or the course run the button names, or shows it again, then updates its page. */
async function setScoreHidden(button: HTMLButtonElement, hidden: boolean): Promise<void> {
  const { scoreId, courseScoreId } = button.dataset;
  const path =
    courseScoreId !== undefined
      ? `/api/v0/course-scores/${encodeURIComponent(courseScoreId)}`
      : scoreId !== undefined
        ? `/api/v0/scores/${encodeURIComponent(scoreId)}`
        : undefined;
  if (path === undefined) return;
  if (button.hasAttribute('aria-busy')) return;
  const status =
    button.closest('[data-visibility-controls]')?.querySelector<BeMusicStatusElement>('[data-visibility-status]') ??
    '[data-visibility-status]';
  for (const line of document.querySelectorAll<BeMusicStatusElement>('[data-visibility-status]')) say(undefined, line);
  const peers = document.querySelectorAll<HTMLButtonElement>('[data-visibility-controls] button:enabled');
  for (const peer of peers) peer.disabled = true;
  button.setAttribute('aria-busy', 'true');
  try {
    const result = await callAccountAPI(path, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hidden }),
    });
    if (result.ok) await refresh();
    else
      say(
        result.code === 'not-your-score' || result.code === 'not-found' ? result.message : t.errors.visibilityFailed,
        status,
      );
  } catch (error) {
    unexpected(error, status);
  } finally {
    for (const peer of peers) peer.disabled = false;
    button.removeAttribute('aria-busy');
  }
}

/** Adds or removes the player the button names as a rival or a block, then updates the page. */
async function changeRival(button: HTMLButtonElement, list: 'rivals' | 'blocks', method: 'PUT' | 'DELETE') {
  const handle = button.dataset.playerHandle;
  if (handle === undefined) return;
  await saveRivalChange(button, `/api/v0/me/${list}/${encodeURIComponent(handle)}`, { method });
}

/** Joins or leaves the event the button names, or deletes it, then updates the page unless told not to. */
async function changeEvent(
  button: HTMLButtonElement,
  method: 'PUT' | 'DELETE',
  suffix: string,
  update = true,
): Promise<boolean> {
  const { eventId } = button.dataset;
  if (eventId === undefined) return false;
  const result = await callAccountAPI(`/api/v0/events/${encodeURIComponent(eventId)}${suffix}`, { method });
  if (!result.ok) {
    if (result.message === t.errors.unknown) unexpected(result.code, '[data-event-status]');
    else say(result.message, '[data-event-status]');
    return false;
  }
  if (update) await refresh();
  return true;
}

async function patchRivals(
  button: HTMLButtonElement,
  body: { allowRivals?: boolean; order?: unknown[] },
): Promise<void> {
  await saveRivalChange(button, '/api/v0/me/rivals', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Rival changes share one ordered list. Serialize changes until the fresh order is on screen. */
let savingRivals = false;
async function saveRivalChange(button: HTMLButtonElement, path: string, init: RequestInit) {
  if (savingRivals) return;
  savingRivals = true;
  const scope = button.closest('[data-rival-scope]');
  const line = scope?.querySelector<BeMusicStatusElement>('[data-rival-status]');
  const controls = document.querySelectorAll<HTMLButtonElement>(
    '[data-rival-scope] button[data-account-action]:enabled',
  );
  for (const control of controls) control.disabled = true;
  button.setAttribute('aria-busy', 'true');
  let error: string | undefined;
  try {
    const result = await callAccountAPI(path, init);
    if (result.ok) await refresh();
    else if (result.code === 'not-found') error = t.errors.rivalFailed;
    else if (result.message === t.errors.unknown) throw new Error(result.code);
    else error = result.message;
  } catch (cause) {
    if (line) unexpected(cause, line);
  } finally {
    if (error && line) say(error, line);
    for (const control of controls) {
      if (control.dataset.accountAction !== 'reorder-rivals' || control.hasAttribute('data-rival-order'))
        control.disabled = false;
    }
    button.removeAttribute('aria-busy');
    savingRivals = false;
  }
}

document.addEventListener('click', (event) => {
  const button =
    event.target instanceof Element
      ? event.target.closest<HTMLButtonElement>('[data-account-action], [data-auth-action]')
      : null;
  const intent = button?.dataset.authAction ?? button?.dataset.accountAction;
  const action = intent === 'close' ? 'close-dialogs' : intent;
  if (button === null || button === undefined || action === undefined || actions[action] === undefined) return;
  event.preventDefault();
  if (button.disabled) return;
  if (button.closest('[data-rival-scope]')) {
    if (savingRivals) return;
    for (const line of document.querySelectorAll<BeMusicStatusElement>('[data-rival-status]:not([hidden])')) {
      say(undefined, line);
    }
  }
  const dialog = button.closest('dialog');
  const statusSelector = dialog === null ? undefined : `#${dialog.id} [data-auth-status]`;
  say(undefined, statusSelector);
  button.disabled = true;
  actions[action](button)
    .catch((error: unknown) => unexpected(error, statusSelector))
    .finally(() => {
      button.disabled = action === 'reorder-rivals' && !button.hasAttribute('data-rival-order');
    });
});

function profileError(input: HTMLInputElement, message?: string) {
  if (message) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
  say(message, `#${input.id}-error`);
}

document.addEventListener('input', ({ target }) => {
  if (target instanceof HTMLInputElement && target.matches('[data-profile-form] input[aria-invalid]'))
    profileError(target);
});

/** Show all local errors together. Only the server knows whether another player owns a handle. */
document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.matches('[data-profile-form]')) return;
  event.preventDefault();
  const handle = form.querySelector<HTMLInputElement>('input[name="handle"]')!;
  const name = form.querySelector<HTMLInputElement>('input[name="displayName"]')!;
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (submit?.disabled) return;
  say(undefined, '[data-settings-status]');
  const checkedHandle = normalizeHandle(handle.value);
  const checkedName = normalizeDisplayName(name.value);
  profileError(handle, checkedHandle.ok ? undefined : describeAccountError('invalid-handle', checkedHandle.reason, t));
  profileError(name, checkedName.ok ? undefined : describeAccountError('invalid-display-name', checkedName.reason, t));
  if (!checkedHandle.ok || !checkedName.ok) {
    (checkedHandle.ok ? name : handle).focus();
    return;
  }
  const values = { handle: handle.value, displayName: name.value };
  if (submit !== null) submit.disabled = true;
  void callAccountAPI('/api/v0/me', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(values),
  })
    .then((result) => {
      if (result.ok) return refresh();
      const field =
        result.code === 'invalid-display-name'
          ? name
          : result.code === 'invalid-handle' || result.code === 'handle-taken'
            ? handle
            : null;
      if (result.message === t.errors.unknown) throw new Error(result.code);
      if (!field) return say(result.message, '[data-settings-status]');
      if (field.value !== (field === handle ? values.handle : values.displayName)) return;
      profileError(field, result.message);
      field.focus();
    })
    .catch((error: unknown) => unexpected(error, '[data-settings-status]'))
    .finally(() => {
      if (submit !== null) submit.disabled = false;
    });
});

/**
 * The event form: its times are the visitor's local times, sent as instants, and its charts one a line. The new
 * event's page opens once it is created.
 */
document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.matches('[data-event-form]')) return;
  event.preventDefault();
  const data = new FormData(form);
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (submit !== null) submit.disabled = true;
  say(undefined, '[data-event-status]');
  void request('/api/v0/events', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      title: formText(data, 'title'),
      description: formText(data, 'description'),
      ruleset: formText(data, 'ruleset'),
      startsAt: new Date(formText(data, 'startsAt')).getTime(),
      endsAt: new Date(formText(data, 'endsAt')).getTime(),
      charts: formText(data, 'charts').split(/\r?\n/u),
    }),
  })
    .then(async (response) => {
      const body = (await response.json().catch(() => ({}))) as { id?: string; error?: string; detail?: string };
      if (response.ok && body.id !== undefined) return location.assign(`/events/${encodeURIComponent(body.id)}`);
      const code = body.error ?? `http-${response.status}`;
      const message = describeAccountError(code, body.detail, t);
      if (message === t.errors.unknown) throw new Error(code);
      say(message, '[data-event-status]');
    })
    .catch((error: unknown) => unexpected(error, '[data-event-status]'))
    .finally(() => {
      if (submit !== null) submit.disabled = false;
    });
});

/** A form field's text, or empty. */
function formText(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
}

/** Shrinks an image to the icon size: the centred square, as WebP (JPEG where the browser cannot write WebP). */
async function toAvatar(bitmap: ImageBitmap): Promise<Blob> {
  const crop = centerSquare(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error(t.cannotEncodeImage);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, crop.x, crop.y, crop.size, crop.size, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  const encode = (type: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  const webp = await encode('image/webp', 0.9);
  if (webp !== null && webp.type === 'image/webp') return webp;
  const jpeg = await encode('image/jpeg', 0.88);
  if (jpeg === null) throw new Error(t.cannotEncodeImage);
  return jpeg;
}

/** Lock both actions until the request and the subsequent page refresh finish. */
async function updateAvatar(source: HTMLInputElement | HTMLButtonElement, file?: File) {
  const controls = source.closest('[data-avatar-controls]');
  const fieldset = controls?.querySelector('fieldset');
  if (!fieldset || fieldset.disabled) return;
  const active = source.closest('[data-avatar-action]');
  fieldset.disabled = true;
  active?.setAttribute('aria-busy', 'true');
  say(undefined, '#avatar-error');
  let failure = file ? t.avatarUploadFailed : t.avatarResetFailed;
  try {
    let request: RequestInit = { method: 'DELETE' };
    if (file) {
      failure = t.cannotReadImage;
      const bitmap = await createImageBitmap(file);
      failure = t.cannotEncodeImage;
      const blob = await toAvatar(bitmap).finally(() => bitmap.close());
      request = { method: 'PUT', headers: { 'content-type': blob.type }, body: blob };
      failure = t.avatarUploadFailed;
    }
    const result = await callAccountAPI('/api/v0/me/avatar', request);
    if (!result.ok) {
      const known = ['avatar-too-large', 'unsupported-image', 'sign-in-required'].includes(result.code);
      return say(known ? result.message : failure, '#avatar-error');
    }
    await refresh();
  } catch (error) {
    if (error instanceof RequestFailure) unexpected(error, '#avatar-error');
    else say(failure, '#avatar-error');
  } finally {
    if (source instanceof HTMLInputElement) source.value = '';
    active?.removeAttribute('aria-busy');
    fieldset.disabled = false;
  }
}

document.addEventListener('change', (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.matches('[data-avatar-input]')) return;
  const file = input.files?.[0];
  if (file) void updateAvatar(input, file);
});

/** What a share card is of: a play, or a course run (`data-card-kind="course"`). */
type CardSource = { kind: 'score'; data: ScoreCardData } | { kind: 'course'; data: CourseCardData };

/** Draws a share card and returns it as an image, PNG unless that is too large for the upload limit. */
async function renderShareCard(card: CardSource, font: CardFont | undefined): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error(t.cannotDrawCard);
  const avatar = await loadImage(card.data.avatarUrl).catch(() => null);
  await loadCardFont(font);
  if (document.fonts !== undefined) await document.fonts.ready;
  const playedOn = new Date(card.data.playedAt).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  if (card.kind === 'course') drawCourseCard(context, card.data, avatar, playedOn);
  else drawScoreCard(context, card.data, avatar, playedOn);
  const encode = (type: string, quality?: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  const png = await encode('image/png');
  if (png !== null && png.size <= CARD_UPLOAD_LIMIT) return png;
  // WebP keeps the text sharper than JPEG at the same size; browsers that cannot write it hand back PNG.
  const webp = await encode('image/webp', 0.92);
  if (webp !== null && webp.type === 'image/webp' && webp.size <= CARD_UPLOAD_LIMIT) return webp;
  const jpeg = await encode('image/jpeg', 0.9);
  if (jpeg === null) throw new Error(t.cannotEncodeCard);
  return jpeg;
}

interface CardFont {
  family: string;
  url: string;
}

/** Loads the card's Latin typeface; without it (or where it fails to load), the card falls back to system fonts. */
async function loadCardFont(font: CardFont | undefined): Promise<void> {
  if (font === undefined || typeof FontFace !== 'function' || document.fonts === undefined) return;
  const face = new FontFace(font.family, `url(${JSON.stringify(font.url)}) format("woff2")`, { weight: '100 900' });
  const loaded = await face.load().catch(() => null);
  if (loaded !== null) document.fonts.add(loaded);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`cannot load ${src}`));
    image.src = src;
  });
}

/**
 * Shows a message with its icon and folded technical details. The status element draws them in its shadow root: an
 * update in place morphs the page around it, and would remove nodes rendered straight into the page.
 */
function renderFeedback(
  target: string | BeMusicStatusElement,
  message: string,
  state: 'pending' | 'success' | 'error',
  error?: unknown,
) {
  const line = typeof target === 'string' ? document.querySelector<BeMusicStatusElement>(target) : target;
  if (!line) return;
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  line.message = message;
  line.state = state === 'pending' ? undefined : state;
  line.detail = text ? { label: t.errorDetails, text } : undefined;
  line.hidden = false;
}

async function copyShareLink() {
  try {
    await navigator.clipboard.writeText(location.href);
    renderFeedback('[data-share-status]', t.linkCopied, 'success');
  } catch (error) {
    renderFeedback('[data-share-status]', t.copyNotAllowed, 'error', error);
  }
}

/** Card uploads started on this page: an update in place sets up sharing again, and must not upload twice. */
const cardUploads = new Set<string>();

let previewURL: string | undefined;

/** Draw a missing card locally for download. Only the owner receives an upload URL. */
async function ensureShareCard(source: HTMLScriptElement): Promise<void> {
  if (source.dataset.hasCard === 'true') return;
  renderFeedback('[data-share-status]', t.cardDrawing, 'pending');
  const data: unknown = JSON.parse(source.textContent ?? '{}');
  const card: CardSource =
    source.dataset.cardKind === 'course'
      ? { kind: 'course', data: data as CourseCardData }
      : { kind: 'score', data: data as ScoreCardData };
  const { fontFamily, fontUrl: fontURL } = source.dataset;
  const font = fontFamily !== undefined && fontURL !== undefined ? { family: fontFamily, url: fontURL } : undefined;
  const blob = await renderShareCard(card, font);
  if (!source.isConnected) return;
  const save = document.querySelector<HTMLAnchorElement>('[data-share-save]');
  const preview = document.querySelector<HTMLImageElement>('[data-card-preview]');
  if (!save || !preview) return;
  if (previewURL) URL.revokeObjectURL(previewURL);
  previewURL = URL.createObjectURL(blob);
  preview.src = previewURL;
  save.href = previewURL;
  save.hidden = false;
  renderFeedback('[data-share-status]', t.cardReady, 'success');

  const upload = source.dataset.upload;
  if (!upload || cardUploads.has(upload)) return;
  cardUploads.add(upload);
  try {
    const response = await fetch(upload, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'content-type': blob.type },
      body: blob,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    source.dataset.hasCard = 'true';
  } catch (error) {
    cardUploads.delete(upload);
    if (source.isConnected) renderFeedback('[data-share-status]', t.cardUploadFailed, 'error', error);
  }
}

async function copyEmbedHTML(): Promise<void> {
  const code = document.querySelector<HTMLTextAreaElement>('[data-embed-html]');
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code.value);
    renderFeedback('[data-embed-status]', t.embedCopied, 'success');
  } catch {
    code.select();
    renderFeedback('[data-embed-status]', t.embedCopyFailed, 'error');
  }
}

function updateReport(field: HTMLTextAreaElement, submit = false) {
  const form = field.form!;
  const length = field.value.trim().length;
  const count = form.querySelector<HTMLElement>('[data-report-count]')!;
  count.textContent = String(length);
  const line = form.querySelector<BeMusicStatusElement>('#report-error')!;
  const message = length > 500 ? form.dataset.long : submit && !length ? form.dataset.required : undefined;
  if (message) {
    field.setAttribute('aria-invalid', 'true');
    renderFeedback(line, message, 'error');
    if (submit) field.focus();
    return false;
  }
  field.removeAttribute('aria-invalid');
  line.hidden = true;
  return true;
}

document.addEventListener('input', (event) => {
  const field = event.target;
  if (field instanceof HTMLTextAreaElement && field.form?.matches('[data-report-form]')) updateReport(field);
});

/** The reports this page has sent or is sending, by the form's address: an update in place redraws the form as new. */
const reports = new Map<string, 'sending' | 'sent'>();

function showReportState() {
  const form = document.querySelector<HTMLFormElement>('[data-report-form]');
  if (!form) return;
  const state = reports.get(form.action);
  const button = form.querySelector('button')!;
  button.disabled = state === 'sending';
  if (state === 'sending') button.setAttribute('aria-busy', 'true');
  else button.removeAttribute('aria-busy');
  form.querySelector('textarea')!.readOnly = state === 'sending';
  const root = form.closest('[data-report]')!;
  root.querySelector('details')!.hidden = state === 'sent';
  root.querySelector<HTMLElement>('[data-report-receipt]')!.hidden = state !== 'sent';
}

/** An update in place keeps the typed reason but resets the counter and the form's state to the server's. */
document.addEventListener('htmx:after:settle', () => {
  const field = document.querySelector<HTMLTextAreaElement>('[data-report-form] textarea');
  if (!field) return;
  updateReport(field);
  showReportState();
});

document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.matches('[data-report-form]')) return;
  event.preventDefault();
  const { action } = form;
  const field = form.querySelector('textarea')!;
  if (reports.has(action) || !updateReport(field, true)) return;
  reports.set(action, 'sending');
  showReportState();
  void request(action, {
    method: 'POST',
    headers: { accept: 'application/json' },
    body: new URLSearchParams({ reason: field.value.trim() }),
  })
    .then((response) => {
      if (response.status !== 204) throw new Error(`HTTP ${response.status}`);
      reports.set(action, 'sent');
      showReportState();
    })
    .catch((error: unknown) => {
      reports.delete(action);
      showReportState();
      const line = form.querySelector<BeMusicStatusElement>('#report-error')!;
      renderFeedback(line, form.dataset.failed!, 'error', error);
    });
});

async function shareWithDevice(button: HTMLButtonElement) {
  if (button.disabled) return;
  button.disabled = true;
  const line = document.querySelector<HTMLElement>('[data-share-status]');
  if (line) line.hidden = true;
  const source = document.querySelector<HTMLScriptElement>('script[data-score-card]');
  try {
    await navigator.share({ title: document.title, text: source?.dataset.shareText, url: location.href });
  } catch (error) {
    if (!button.isConnected || (error instanceof Error && error.name === 'AbortError')) return;
    renderFeedback('[data-share-status]', t.nativeShareFailed, 'error', error);
  } finally {
    button.disabled = false;
  }
}

/** The share buttons, listened for on the document so they keep working when the page is updated in place. */
document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const native = target?.closest<HTMLButtonElement>('[data-share-native]');
  if (target?.closest('[data-embed-copy]') != null) {
    void copyEmbedHTML();
  } else if (native) {
    void shareWithDevice(native);
  } else if (target?.closest('[data-share-copy]') != null) {
    void copyShareLink();
  }
});

/** Shows the system share button where there is one, and makes the card. Runs again after an update in place. */
function setUpSharing(): void {
  const source = document.querySelector<HTMLScriptElement>('script[data-score-card]');
  if (source === null) return;
  const native = document.querySelector<HTMLButtonElement>('[data-share-native]');
  if (native !== null && typeof navigator.share === 'function') native.hidden = false;
  void ensureShareCard(source).catch((error: unknown) => {
    if (source.isConnected) renderFeedback('[data-share-status]', t.cardFailed, 'error', error);
  });
}

/**
 * Runs `start` once the page is the one being shown. A page prerendered from a hovered link (src/pages/speculation.ts)
 * runs this script before the viewer opens it, and may never be opened; setting up sharing uploads the play's card, so
 * it waits for the page to be activated.
 */
function whenShown(start: () => void): void {
  if ((document as Document & { prerendering?: boolean }).prerendering === true) {
    document.addEventListener('prerenderingchange', start, { once: true });
  } else start();
}

whenShown(() => {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setUpSharing);
  else setUpSharing();
  document.addEventListener('htmx:after:settle', setUpSharing);
});
