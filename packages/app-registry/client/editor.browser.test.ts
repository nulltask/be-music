import { expect, test } from 'vite-plus/test';
import { mountEditor } from './editor.ts';

test('the link editor counts links once there are any, and stops at the limit with the reason', () => {
  const form = document.createElement('form');
  form.innerHTML = `<div data-editor="links" data-lead="Pages to share." data-add="Add a link" data-max="2"
      data-full="Up to 2 links."></div><label>Links <textarea name="links"></textarea></label>`;
  document.body.append(form);
  const root = form.querySelector('div')!;
  const field = form.querySelector('textarea')!;
  const button = (name: string) => [...root.querySelectorAll('button')].find((b) => b.textContent!.includes(name))!;
  try {
    mountEditor(root);
    expect(root.textContent).toContain('Pages to share.');
    expect(root.textContent).not.toContain('· 0');
    button('Add a link').click();
    expect(root.textContent).toContain('· 1');
    const input = root.querySelector('input')!;
    input.value = 'https://example.com';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(field.value).toBe('https://example.com');
    expect(button('Add a link').disabled).toBe(false);
    button('Add a link').click();
    expect(button('Add a link').disabled).toBe(true);
    expect(root.querySelector('#links-full')!.textContent).toBe('Up to 2 links.');
    button('Bulk edit').click();
    expect(field.closest('label')!.hidden).toBe(false);
    button('Edit fields').click();
    expect(field.closest('label')!.hidden).toBe(true);
  } finally {
    form.remove();
  }
});
