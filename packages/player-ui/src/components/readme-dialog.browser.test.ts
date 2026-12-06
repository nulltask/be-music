import { afterEach, expect, test } from 'vite-plus/test';
import { defineBeMusicElements } from '../register.ts';

defineBeMusicElements();

async function mount(text: string | undefined, tabs: readonly string[] = []) {
  const readme = document.createElement('be-music-readme-dialog');
  readme.tabs = tabs;
  readme.text = text;
  document.body.append(readme);
  await readme.updateComplete;
  const root = readme.shadowRoot!;
  const events: [string, unknown][] = [];
  for (const name of ['readme-close', 'readme-tab'])
    readme.addEventListener(name, (event) => events.push([name, (event as CustomEvent).detail]));
  return { readme, root, events, dialog: root.querySelector('dialog')! };
}

afterEach(() => document.body.replaceChildren());

test('opens while it has a text and closes when its owner clears it', async () => {
  const { readme, dialog } = await mount(undefined);
  expect(readme.open).toBe(false);
  expect(dialog.open).toBe(false);
  readme.text = 'hello';
  await readme.updateComplete;
  expect(readme.open).toBe(true);
  expect(dialog.open).toBe(true);
  readme.text = undefined;
  await readme.updateComplete;
  expect(dialog.open).toBe(false);
});

test('links web and mail addresses and never reads the text as HTML', async () => {
  const { root } = await mount('Site: https://example.com/a <b>bold</b>\nMail: me@example.com');
  const links = [...root.querySelectorAll('a')];
  expect(links.map((link) => [link.textContent, link.getAttribute('href'), link.target, link.rel])).toEqual([
    ['https://example.com/a', 'https://example.com/a', '_blank', 'noopener noreferrer'],
    ['me@example.com', 'mailto:me@example.com', '_blank', 'noopener noreferrer'],
  ]);
  expect(root.querySelector('b')).toBeNull();
  expect(root.querySelector('pre')!.textContent).toContain('<b>bold</b>');
});

test('asks its owner to close from the button, Escape and the backdrop, but not from the card', async () => {
  const { root, dialog, events } = await mount('text');
  root.querySelector<HTMLButtonElement>('footer button')!.click();
  const cancel = new Event('cancel', { cancelable: true });
  dialog.dispatchEvent(cancel);
  dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  root.querySelector('pre')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(cancel.defaultPrevented).toBe(true);
  expect(events).toEqual([
    ['readme-close', null],
    ['readme-close', null],
    ['readme-close', null],
  ]);
  expect(dialog.open).toBe(true);
});

test('shows tabs for two or more texts and asks for another one', async () => {
  const single = await mount('one', ['README.txt']);
  expect(single.root.querySelector('[role="tab"]')).toBeNull();
  expect(single.root.querySelector('.hint')!.textContent).toBe('↑↓ to scroll · Enter or Esc to close');
  single.readme.remove();

  const { readme, root, events } = await mount('one', ['README.txt', 'history.txt']);
  const tabs = () => [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  expect(tabs().map((tab) => [tab.textContent!.trim(), tab.getAttribute('aria-selected')])).toEqual([
    ['README.txt', 'true'],
    ['history.txt', 'false'],
  ]);
  expect(root.querySelector('section')!.getAttribute('aria-labelledby')).toBe('readme-tab-0');
  expect(root.querySelector('.hint')!.textContent).toMatch(/^←→ to switch files · /);
  tabs()[0]!.click();
  tabs()[1]!.click();
  expect(events).toEqual([['readme-tab', { index: 1 }]]);
  readme.selectedTab = 1;
  readme.text = 'two';
  await readme.updateComplete;
  expect(tabs().map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'true']);
  expect(root.querySelector('pre')!.textContent!.trim()).toBe('two');
});

test('scrolls the text within its ends and opens each text at the top', async () => {
  const { readme, root } = await mount(Array.from({ length: 400 }, (_, line) => `line ${line}`).join('\n'));
  const body = root.querySelector('section')!;
  // Without a theme the card does not cap its height, so the test caps the text's.
  body.style.height = '100px';
  readme.scrollTextBy(-50);
  expect(body.scrollTop).toBe(0);
  readme.scrollTextBy(120);
  expect(body.scrollTop).toBe(120);
  readme.scrollTextBy(1e9);
  expect(body.scrollTop).toBe(body.scrollHeight - body.clientHeight);
  readme.text = `${readme.text}\nmore`;
  await readme.updateComplete;
  expect(body.scrollTop).toBe(0);
});

test('closes its dialog when removed from the page', async () => {
  const { readme, dialog } = await mount('text');
  readme.remove();
  expect(dialog.open).toBe(false);
});
