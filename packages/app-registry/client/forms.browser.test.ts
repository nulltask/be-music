import { expect, test, vi } from 'vite-plus/test';
import { guardForms } from './forms.ts';

test('an update stays busy until navigation', async () => {
  const root = document.implementation.createHTMLDocument();
  const form = root.createElement('form');
  form.method = 'post';
  form.action = location.origin + '/drafts/example/update';
  form.dataset.update = '';
  form.innerHTML = '<button type="submit">Create update draft</button>';
  root.body.append(form);
  const button = form.querySelector('button')!;
  const submit = vi.spyOn(form, 'requestSubmit').mockImplementation(() => {});
  vi.stubGlobal('fetch', async () => Response.json({}));
  try {
    guardForms(root);
    const send = () =>
      form.dispatchEvent(new SubmitEvent('submit', { submitter: button, bubbles: true, cancelable: true }));
    send();
    send();
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    send();
    expect(button.disabled).toBe(true);
    expect(submit).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a destructive action requires fresh confirmation and submits only once', async () => {
  const root = document.implementation.createHTMLDocument();
  root.body.innerHTML =
    '<dialog open><form data-destructive-form method="post"><input type="checkbox" name="confirm" value="yes" required><button type="submit" disabled data-confirm-action>Take down</button></form></dialog>';
  const form = root.querySelector('form')!;
  form.action = location.origin + '/drafts/example/take-down';
  const input = root.querySelector('input')!;
  const button = root.querySelector('button')!;
  const dialog = root.querySelector('dialog')!;
  const submit = vi.spyOn(form, 'requestSubmit').mockImplementation(() => {});
  vi.stubGlobal('fetch', async () => Response.json({}));
  try {
    guardForms(root);
    const toggle = () => {
      input.checked = !input.checked;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    toggle();
    expect(button.disabled).toBe(false);
    toggle();
    expect(button.disabled).toBe(true);
    toggle();
    dialog.dispatchEvent(new Event('close'));
    const close = root.createElement('form');
    close.method = 'dialog';
    close.dataset['dialogClose'] = '';
    dialog.append(close);
    const leave = () => close.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
    expect(leave()).toBe(true);
    expect(button.disabled).toBe(true);
    expect(input.checked).toBe(false);
    toggle();
    const send = () =>
      form.dispatchEvent(new SubmitEvent('submit', { submitter: button, bubbles: true, cancelable: true }));
    send();
    send();
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(new FormData(form).get('confirm')).toBe('yes');
    expect(dialog.dispatchEvent(new Event('cancel', { cancelable: true }))).toBe(false);
    expect(leave()).toBe(false);
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a form sent by a button outside it, as in a dialog, is sent once', async () => {
  const root = document.implementation.createHTMLDocument();
  root.body.innerHTML = `<form method="post" action="${location.origin}/teams" id="made" data-update></form>
    <button type="submit" form="made">Create</button>`;
  const form = root.querySelector('form')!;
  const button = root.querySelector('button')!;
  const submit = vi.spyOn(form, 'requestSubmit').mockImplementation(() => {});
  vi.stubGlobal('fetch', async () => Response.json({}));
  try {
    guardForms(root);
    const send = () => form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
    send();
    expect(button.getAttribute('aria-busy')).toBe('true');
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    send();
    expect(button.disabled).toBe(true);
    expect(submit).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});
