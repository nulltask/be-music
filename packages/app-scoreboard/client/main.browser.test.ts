import { afterEach, beforeAll, expect, test, vi } from 'vite-plus/test';
import type { BeMusicStatusElement } from '@be-music/service-web-theme/client';

// The DOM action and API request are real; only the page-refresh transport is replaced.
const refresh = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('htmx.org', () => ({ default: { ajax: refresh } }));

beforeAll(async () => {
  document.documentElement.lang = 'en';
  await import('./main.ts');
});

afterEach(() => {
  document.body.replaceChildren();
  refresh.mockClear();
  vi.unstubAllGlobals();
});

function startRequest() {
  let respond!: (response: Response) => void;
  const fetch = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        respond = resolve;
      }),
  );
  vi.stubGlobal('fetch', fetch);
  return { fetch, respond: (response: Response) => respond(response) };
}

function profileForm(): HTMLFormElement {
  const form = document.createElement('form');
  form.setAttribute('data-profile-form', '');
  for (const [name, value] of [
    ['handle', 'new_name'],
    ['displayName', 'Mina Vale'],
  ] as const) {
    const field = document.createElement('input');
    field.name = name;
    field.value = value;
    field.id = name === 'handle' ? 'settings-handle' : 'settings-name';
    const error = document.createElement('be-music-status');
    error.id = field.id + '-error';
    form.append(field, error);
  }
  const button = document.createElement('button');
  button.type = 'submit';
  button.textContent = 'Save profile';
  form.append(button);
  document.body.append(form);
  return form;
}

function status(target: string): BeMusicStatusElement {
  const line = document.createElement('be-music-status') as BeMusicStatusElement;
  line.setAttribute(target, '');
  document.body.append(line);
  return line;
}

test('submits both profile fields and refreshes the current page after the save succeeds', async () => {
  const form = profileForm();
  const button = form.querySelector('button')!;
  const line = status('data-settings-status');
  line.message = 'An earlier request failed.';
  const { fetch, respond } = startRequest();
  form.requestSubmit(button);

  expect(button.disabled).toBe(true);
  expect(button.hasAttribute('data-pending')).toBe(true);
  await vi.waitFor(() => expect(document.querySelector('.be-music-activity')).not.toBeNull());
  expect(line.hidden).toBe(true);
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/v0/me', {
    credentials: 'same-origin',
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: '{"handle":"new_name","displayName":"Mina Vale"}',
  });
  respond(new Response(null, { status: 204 }));

  await vi.waitFor(() => expect(button.disabled).toBe(false));
  expect(refresh).toHaveBeenCalledExactlyOnceWith('GET', location.pathname + location.search, {
    target: 'main',
    select: 'main',
    swap: 'outerMorph',
    selectOOB: '#site-header:outerMorph',
  });
});

test('shows a profile validation error and re-enables the form without refreshing', async () => {
  const form = profileForm();
  const button = form.querySelector('button')!;
  const line = status('data-settings-status');
  const { respond } = startRequest();
  form.requestSubmit(button);
  respond(Response.json({ error: 'handle-taken' }, { status: 409 }));

  await vi.waitFor(() => expect(button.disabled).toBe(false));
  const error = form.querySelector<BeMusicStatusElement>('#settings-handle-error')!;
  expect(error.message).toBe('This handle is already in use. Enter a different handle.');
  expect(error.hidden).toBe(false);
  expect(line.hidden).toBe(true);
  expect(document.activeElement).toBe(form.querySelector('#settings-handle'));
  expect(refresh).not.toHaveBeenCalled();
});

test('shows both local errors and clears only the edited field', () => {
  const form = profileForm();
  const { fetch } = startRequest();
  const handle = form.querySelector<HTMLInputElement>('#settings-handle')!;
  const name = form.querySelector<HTMLInputElement>('#settings-name')!;
  handle.value = 'ab';
  name.value = ' ';
  form.requestSubmit();
  expect(fetch).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(handle);
  expect(form.querySelectorAll('[aria-invalid="true"]')).toHaveLength(2);
  expect(form.querySelector<BeMusicStatusElement>('#settings-name-error')!.message).toBe('Enter a display name.');
  handle.value = 'valid_handle';
  handle.dispatchEvent(new Event('input', { bubbles: true }));
  expect(handle.hasAttribute('aria-invalid')).toBe(false);
  expect(form.querySelector<BeMusicStatusElement>('#settings-handle-error')!.hidden).toBe(true);
  expect(name.getAttribute('aria-invalid')).toBe('true');
});

test('routes a rejected display name to its field', async () => {
  const form = profileForm();
  const { respond } = startRequest();
  form.requestSubmit();
  respond(Response.json({ error: 'invalid-display-name', detail: 'characters' }, { status: 400 }));
  await vi.waitFor(() => expect(form.querySelector('#settings-name')!.getAttribute('aria-invalid')).toBe('true'));
  expect(form.querySelector('#settings-handle')!.hasAttribute('aria-invalid')).toBe(false);
});

test.each([
  ['hide-score', 'scoreId', '/api/v0/scores/run-123', true],
  ['show-score', 'courseScoreId', '/api/v0/course-scores/run-123', false],
] as const)('the %s control changes the named play and refreshes after success', async (action, id, path, hidden) => {
  const button = document.createElement('button');
  button.dataset.accountAction = action;
  button.dataset[id] = 'run-123';
  const label = document.createElement('span');
  label.textContent = hidden ? 'Hide' : 'Show';
  button.append(label);
  document.body.append(button);
  const { fetch, respond } = startRequest();
  label.click();
  button.click();
  expect(button.getAttribute('aria-busy')).toBe('true');
  expect(button.disabled).toBe(true);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(path, {
    credentials: 'same-origin',
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: hidden ? '{"hidden":true}' : '{"hidden":false}',
  });
  respond(new Response(null, { status: 204 }));
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  expect(refresh).toHaveBeenCalledTimes(1);
});

test('explains why the visibility change was refused and leaves the current page in place', async () => {
  const button = document.createElement('button');
  button.dataset.accountAction = 'hide-score';
  button.dataset.scoreId = 'run-123';
  document.body.append(button);
  const line = status('data-visibility-status');
  const { respond } = startRequest();
  button.click();
  respond(Response.json({ error: 'not-your-score' }, { status: 403 }));

  await vi.waitFor(() => expect(button.disabled).toBe(false));
  expect(line.message).toBe('You can only change visibility settings for your own plays.');
  expect(button.hasAttribute('aria-busy')).toBe(false);
  button.click();
  expect(line.hidden).toBe(true);
  respond(new Response(null, { status: 500 }));
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  expect(line.shadowRoot!.textContent).toContain('The service is temporarily unavailable.');
  expect(line.shadowRoot!.querySelector('details')?.textContent).toContain('HTTP 500');
  button.click();
  respond(new Response(null, { status: 400 }));
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  expect(line.message).toBe('Couldn’t update the visibility settings. Please try again.');
  expect(line.hidden).toBe(false);
  expect(refresh).not.toHaveBeenCalled();
});

test('copies the embed HTML and selects it for manual copying if clipboard access fails', async () => {
  const code = document.createElement('textarea');
  code.setAttribute('data-embed-html', '');
  code.value = '<iframe src="https://example.org/embed/charts/test?ruleset=lr2&amp;lang=en"></iframe>';
  const button = document.createElement('button');
  button.setAttribute('data-embed-copy', '');
  document.body.append(code, button);
  const line = status('data-embed-status');
  line.hidden = true;
  const write = vi
    .spyOn(navigator.clipboard, 'writeText')
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('Denied'));
  try {
    button.click();
    await vi.waitFor(() => expect(line.shadowRoot!.textContent).toContain('Embed code copied.'));
    expect(line.hidden).toBe(false);
    const check = line.shadowRoot!.querySelector('svg path')?.getAttribute('d');
    expect(check).toBeTruthy();
    expect(write).toHaveBeenCalledExactlyOnceWith(code.value);
    button.click();
    await vi.waitFor(() =>
      expect(line.shadowRoot!.textContent).toContain('Couldn’t copy the embed code. Copy the selected HTML manually.'),
    );
    expect(line.shadowRoot!.querySelector('svg path')).toBeInstanceOf(SVGPathElement);
    expect(line.shadowRoot!.querySelector('svg path')?.getAttribute('d')).not.toBe(check);
    expect(code.selectionStart).toBe(0);
    expect(code.selectionEnd).toBe(code.value.length);
  } finally {
    write.mockRestore();
  }
});

function avatarControls() {
  const controls = document.createElement('div');
  controls.setAttribute('data-avatar-controls', '');
  const fieldset = document.createElement('fieldset');
  const input = document.createElement('input');
  input.type = 'file';
  input.setAttribute('data-avatar-input', '');
  input.dataset.avatarAction = 'upload';
  const reset = document.createElement('button');
  reset.dataset.avatarAction = 'reset';
  reset.dataset.accountAction = 'remove-avatar';
  fieldset.append(input, reset);
  document.body.append(controls);
  const line = status('data-avatar-status');
  line.id = 'avatar-error';
  controls.append(fieldset, line);
  const select = () => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['broken'], 'broken.png', { type: 'image/png' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  return { fieldset, input, reset, line, select };
}

test('locks both avatar actions while resetting and allows a retry after failure', async () => {
  const { fieldset, input, reset, line, select } = avatarControls();
  const { fetch, respond } = startRequest();
  reset.click();
  expect(reset.getAttribute('aria-busy')).toBe('true');
  expect(input.matches(':disabled')).toBe(true);
  reset.click();
  select();
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/v0/me/avatar', { credentials: 'same-origin', method: 'DELETE' });
  respond(Response.json({ error: 'unknown' }, { status: 500 }));
  await vi.waitFor(() => expect(fieldset.disabled).toBe(false));
  expect(reset.hasAttribute('aria-busy')).toBe(false);
  expect(line.shadowRoot!.textContent).toContain('The service is temporarily unavailable.');
  reset.click();
  respond(Response.json({ error: 'unknown' }, { status: 400 }));
  await vi.waitFor(() => expect(fieldset.disabled).toBe(false));
  expect(line.message).toBe('Couldn’t restore the default avatar. Try again.');
  select();
  expect(line.hidden).toBe(true);
  expect(input.getAttribute('aria-busy')).toBe('true');
  expect(reset.matches(':disabled')).toBe(true);
  await vi.waitFor(() => expect(line.message).toBe('Couldn’t read this image. Choose another image.'));
  expect(input.value).toBe('');
  expect(fieldset.disabled).toBe(false);
  expect(refresh).not.toHaveBeenCalled();
});

test('uploads the converted avatar once and shows size errors beside the buttons', async () => {
  const { fieldset, reset, line, select } = avatarControls();
  const { fetch, respond } = startRequest();
  const bitmap = await createImageBitmap(new ImageData(2, 2));
  vi.stubGlobal('createImageBitmap', async () => bitmap);
  select();
  reset.click();
  select();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(fetch).toHaveBeenCalledWith(
    '/api/v0/me/avatar',
    expect.objectContaining({ method: 'PUT', body: expect.any(Blob) }),
  );
  respond(Response.json({ error: 'avatar-too-large' }, { status: 413 }));
  await vi.waitFor(() => expect(fieldset.disabled).toBe(false));
  expect(line.message).toBe('This image is too large. Choose another image.');
  expect(line.hidden).toBe(false);
});

function rivalRow(action: string) {
  const row = document.createElement('div');
  row.setAttribute('data-rival-scope', '');
  const button = document.createElement('button');
  button.dataset.accountAction = action;
  button.dataset.playerHandle = 'other';
  const line = status('data-rival-status');
  line.hidden = true;
  row.append(button, line);
  document.body.append(row);
  return { button, line };
}

test('rival changes lock other rows and show errors only beside the affected player', async () => {
  const a = rivalRow('add-rival');
  const b = rivalRow('remove-rival');
  const { fetch, respond } = startRequest();
  a.button.click();
  a.button.click();
  b.button.click();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(a.button.getAttribute('aria-busy')).toBe('true');
  expect(b.button.disabled).toBe(true);
  respond(Response.json({ error: 'rivals-not-allowed' }, { status: 403 }));
  await vi.waitFor(() => expect(a.button.disabled).toBe(false));
  expect(a.line.message).toBe('You can’t add this player as a rival.');
  expect(b.line.hidden).toBe(true);
  expect(b.button.disabled).toBe(false);
  expect(a.button.hasAttribute('aria-busy')).toBe(false);
  b.button.click();
  expect(a.line.hidden).toBe(true);
  respond(new Response(null, { status: 204 }));
  await vi.waitFor(() => expect(b.button.disabled).toBe(false));
  expect(refresh).toHaveBeenCalledTimes(1);
});

test('link feedback folds technical errors and clears them after a successful copy', async () => {
  const line = status('data-share-status');
  line.hidden = true;
  const button = document.createElement('button');
  button.setAttribute('data-share-copy', '');
  document.body.append(button);
  const write = vi
    .spyOn(navigator.clipboard, 'writeText')
    .mockRejectedValueOnce(new Error('Permission denied'))
    .mockResolvedValueOnce(undefined);
  try {
    button.click();
    await vi.waitFor(() => expect(line.shadowRoot!.textContent).toContain('Couldn’t copy the link.'));
    expect(line.hidden).toBe(false);
    expect(line.shadowRoot!.querySelector('details')?.open).toBe(false);
    expect(line.shadowRoot!.querySelector('details')?.textContent).toContain('Permission denied');
    expect(line.shadowRoot!.querySelector('svg path')).toBeInstanceOf(SVGPathElement);
    button.click();
    await vi.waitFor(() => expect(line.shadowRoot!.textContent).toContain('Link copied.'));
    expect(line.shadowRoot!.querySelector('details')).toBeNull();
    expect(line.shadowRoot!.querySelector('svg path')).toBeInstanceOf(SVGPathElement);
  } finally {
    write.mockRestore();
  }
});

test('device sharing ignores repeated clicks, explains failures and stays silent on cancellation', async () => {
  const button = document.createElement('button');
  button.setAttribute('data-share-native', '');
  const line = status('data-share-status');
  document.body.append(button);
  let fail!: (reason: unknown) => void;
  const share = vi.fn(
    () =>
      new Promise<void>((_, reject) => {
        fail = reject;
      }),
  );
  vi.stubGlobal('navigator', { share });
  button.click();
  button.click();
  expect(button.disabled).toBe(true);
  expect(share).toHaveBeenCalledTimes(1);
  expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: location.href, title: document.title }));
  fail(new DOMException('Access denied', 'NotAllowedError'));
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  expect(line.hidden).toBe(false);
  expect(line.shadowRoot!.textContent).toContain(
    'Couldn’t share this play. Use “Copy link” to share the link instead.',
  );
  expect(line.shadowRoot!.querySelector('svg path')).toBeInstanceOf(SVGPathElement);
  expect(line.shadowRoot!.querySelector('details')?.open).toBe(false);
  expect(line.shadowRoot!.querySelector('details')?.textContent).toContain('Access denied');
  button.click();
  fail(new DOMException('Cancelled', 'AbortError'));
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  expect(line.hidden).toBe(true);
  share.mockResolvedValueOnce(undefined);
  button.click();
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  expect(line.hidden).toBe(true);
  expect(share).toHaveBeenCalledTimes(3);
});

test('profile failures keep diagnostics folded and distinguish network, server and unexpected errors', async () => {
  const form = profileForm();
  const button = form.querySelector('button')!;
  const line = status('data-settings-status');
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce(Response.json({ error: 'internal' }, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ error: 'unrecognized' }, { status: 400 }));
  vi.stubGlobal('fetch', fetch);
  for (const [message, detail] of [
    ['Couldn’t connect. Check your internet connection and try again.', 'Failed to fetch'],
    ['The service is temporarily unavailable. Please try again later.', 'HTTP 503'],
    ['An unexpected error occurred. Please try again.', 'unrecognized'],
  ] as const) {
    form.requestSubmit(button);
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(line.hidden).toBe(false);
    expect(line.message).toBe(message);
    expect(line.shadowRoot!.querySelector('svg path')).toBeInstanceOf(SVGPathElement);
    expect(line.shadowRoot!.querySelector('details')?.open).toBe(false);
    expect(line.shadowRoot!.querySelector('details')?.textContent).toContain(detail);
    line.shadowRoot!.querySelector('details')!.open = true;
  }
});

test('reports validate inline, retain the reason after failure and submit once per attempt', async () => {
  const root = document.createElement('div');
  root.setAttribute('data-report', '');
  root.innerHTML = `<details open><form novalidate data-report-form data-required="Required" data-long="Too long" data-failed="Try again"><textarea name="reason"></textarea><be-music-status id="report-error" hidden></be-music-status><span data-report-count></span><button>Send</button></form></details><div data-report-receipt hidden></div>`;
  document.body.append(root);
  const form = root.querySelector('form')!;
  const field = root.querySelector('textarea')!;
  const line = root.querySelector<BeMusicStatusElement>('#report-error')!;
  const button = root.querySelector('button')!;
  const { fetch, respond } = startRequest();
  field.value = '  ';
  form.requestSubmit();
  expect(line.message).toContain('Required');
  expect(document.activeElement).toBe(field);
  field.value = 'a'.repeat(501);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  expect(line.message).toContain('Too long');
  expect(root.querySelector('[data-report-count]')?.textContent).toBe('501');
  form.requestSubmit();
  expect(fetch).not.toHaveBeenCalled();
  field.value = 'a'.repeat(500);
  form.requestSubmit();
  form.requestSubmit();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(button.getAttribute('aria-busy')).toBe('true');
  expect(field.readOnly).toBe(true);
  respond(new Response(null, { status: 503 }));
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  expect(line.message).toContain('Try again');
  expect(field.value).toBe('a'.repeat(500));
  expect(field.readOnly).toBe(false);
  form.requestSubmit();
  respond(new Response(null, { status: 204 }));
  await vi.waitFor(() => expect(root.querySelector('details')?.hidden).toBe(true));
  expect(root.querySelector('[data-report-receipt]')?.hasAttribute('hidden')).toBe(false);
});

test('both restore buttons lock together and failures follow the active one', async () => {
  const controls = Array.from({ length: 2 }, () => {
    const group = document.createElement('div');
    group.setAttribute('data-visibility-controls', '');
    const button = document.createElement('button');
    button.dataset.accountAction = 'show-score';
    button.dataset.scoreId = 'hidden';
    const line = status('data-visibility-status');
    group.append(button, line);
    document.body.append(group);
    return { button, line };
  });
  const { fetch, respond } = startRequest();
  const [top, bottom] = controls;
  top!.button.click();
  bottom!.button.click();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(bottom!.button.disabled).toBe(true);
  respond(Response.json({ error: 'not-found' }, { status: 404 }));
  await vi.waitFor(() => expect(top!.button.disabled).toBe(false));
  expect(top!.line.hidden).toBe(false);
  expect(bottom!.line.hidden).toBe(true);
  bottom!.button.click();
  expect(top!.line.hidden).toBe(true);
  expect(top!.button.disabled).toBe(true);
  respond(Response.json({ error: 'not-found' }, { status: 404 }));
  await vi.waitFor(() => expect(bottom!.button.disabled).toBe(false));
  expect(bottom!.line.hidden).toBe(false);
  expect(top!.button.disabled).toBe(false);
});

test('a failed guest sign-out is explained inside its dialog', async () => {
  const dialog = document.createElement('dialog');
  dialog.id = 'guest-sign-out';
  const button = document.createElement('button');
  button.dataset.accountAction = 'sign-out';
  const line = status('data-auth-status');
  line.hidden = true;
  dialog.append(button, line);
  document.body.append(dialog);
  dialog.showModal();
  const { fetch, respond } = startRequest();
  button.click();
  // The browser's pushes stop first.
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/auth/sign-out', expect.anything()));
  respond(new Response(null, { status: 503 }));
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  expect(dialog.open).toBe(true);
  expect(line.hidden).toBe(false);
  expect(line.message).toBe('The service is temporarily unavailable. Please try again later.');
});

test('shows the localized link error until the player fixes the entry', () => {
  const field = document.createElement('textarea');
  field.id = 'player-links';
  field.dataset.invalidLink = 'Invalid URL';
  field.dataset.tooManyLinks = 'Too many links';
  document.body.append(field);
  for (const [value, error] of [
    ['http://example.com', 'Invalid URL'],
    ['https://example.com\n'.repeat(9), 'Too many links'],
    ['https://example.com', ''],
  ] as const) {
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(field.validationMessage).toBe(error);
  }
});
