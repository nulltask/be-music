import { describe, expect, test } from 'vite-plus/test';
import { COPIED_MS, copyEmbedCode, copyFrom } from './copy.ts';

function fakeButton(attributes: Record<string, string>) {
  const values = new Map(Object.entries(attributes));
  return {
    values,
    getAttribute: (name: string) => values.get(name) ?? null,
    setAttribute: (name: string, value: string) => void values.set(name, value),
  };
}

describe('copyFrom', () => {
  const attributes = {
    'data-copy': 'https://registry.example/tables/x/',
    'data-copied': 'Copied',
    'data-tooltip': 'Copy',
  };

  test('copies the value, says so in the tooltip and the status, then reads as before', async () => {
    const button = fakeButton(attributes);
    const status = { textContent: '' as string | null };
    const written: string[] = [];
    const scheduled: [() => void, number][] = [];
    const copied = await copyFrom(
      button,
      status,
      async (text) => void written.push(text),
      (run, ms) => void scheduled.push([run, ms]),
    );
    expect(copied).toBe(true);
    expect(written).toEqual(['https://registry.example/tables/x/']);
    expect(button.values.get('data-tooltip')).toBe('Copied');
    expect(status.textContent).toBe('Copied');
    expect(scheduled.map(([, ms]) => ms)).toEqual([COPIED_MS]);
    scheduled[0]![0]();
    expect(button.values.get('data-tooltip')).toBe('Copy');
    expect(status.textContent).toBe('');
  });

  test('reads as before after two copies in a row', async () => {
    const button = fakeButton(attributes);
    const status = { textContent: '' as string | null };
    const scheduled: (() => void)[] = [];
    const copy = () =>
      copyFrom(
        button,
        status,
        async () => {},
        (run) => void scheduled.push(run),
      );
    await copy();
    await copy();
    // The first press's wait ends while the second still says it copied.
    scheduled[0]!();
    expect(button.values.get('data-tooltip')).toBe('Copied');
    expect(status.textContent).toBe('Copied');
    scheduled[1]!();
    expect(button.values.get('data-tooltip')).toBe('Copy');
    expect(status.textContent).toBe('');
  });

  test('changes nothing when the browser refuses the copy', async () => {
    const button = fakeButton(attributes);
    const status = { textContent: '' as string | null };
    const copied = await copyFrom(
      button,
      status,
      () => Promise.reject(new Error('denied')),
      () => {
        throw new Error('nothing to undo');
      },
    );
    expect(copied).toBe(false);
    expect(button.values.get('data-tooltip')).toBe('Copy');
    expect(status.textContent).toBe('');
  });

  test('offers manual copying when a release ID cannot be copied', async () => {
    const button = fakeButton({ ...attributes, 'data-manual': 'Copy manually' });
    const status = { textContent: '' };
    expect(await copyFrom(button, status, () => Promise.reject(new Error('denied')))).toBe(false);
    expect(status.textContent).toBe('Copy manually');
  });

  test('copies nothing from a button without a value', async () => {
    const written: string[] = [];
    expect(await copyFrom(fakeButton({ 'data-copied': 'Copied' }), null, async (text) => void written.push(text))).toBe(
      false,
    );
    expect(written).toEqual([]);
  });
});

test('copies the exact embed code and selects it only when copying fails', async () => {
  const calls: string[] = [];
  const field = {
    value: '<iframe src="a?x=1&amp;y=2"></iframe>',
    focus: () => calls.push('focus'),
    select: () => calls.push('select'),
  };
  expect(
    await copyEmbedCode(field, async (value) => {
      calls.push(value);
    }),
  ).toBe(true);
  expect(calls).toEqual([field.value]);
  expect(
    await copyEmbedCode(field, () => {
      throw new Error('denied');
    }),
  ).toBe(false);
  expect(calls).toEqual([field.value, 'focus', 'select']);
});
