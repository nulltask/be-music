import { afterEach, expect, test, vi } from 'vite-plus/test';
import type { RecentNotifications } from '../src/requests.ts';
import { BeMusicNotificationListElement } from './bell-list.ts';

customElements.define('be-music-notification-list', BeMusicNotificationListElement);

const page = (from: number, count: number, next?: string): RecentNotifications => ({
  notifications: Array.from({ length: count }, (_, index) => ({
    title: `Notification ${from - index}`,
    href: '/there',
    createdAt: from - index,
    read: true,
  })),
  ...(next === undefined ? {} : { next }),
  pushes: false,
});

/** The bell's popover, whose requests `answer` gets in order. */
function bell(answer: (path: string) => RecentNotifications | undefined) {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (path: string) => {
    asked.push(path);
    const body = answer(path);
    return body === undefined ? new Response(null, { status: 503 }) : Response.json(body);
  });
  const popover = document.createElement('div');
  popover.popover = 'auto';
  const list = document.createElement('be-music-notification-list') as BeMusicNotificationListElement;
  popover.append(list);
  document.body.append(popover);
  const root = list.shadowRoot!;
  return {
    asked,
    popover,
    list,
    root,
    titles: () => Array.from(root.querySelectorAll('.title'), (title) => title.textContent),
    toEnd: () => list.scrollTo(0, list.scrollHeight),
  };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

test('reads older notifications as the list is scrolled, to the oldest', async () => {
  const { asked, popover, root, titles, toEnd } = bell((path) =>
    path.endsWith('?cursor=c1') ? page(35, 5) : page(65, 30, 'c1'),
  );
  popover.showPopover();
  await vi.waitFor(() => expect(titles()).toHaveLength(30));
  // Nothing older is asked for until someone scrolls.
  expect(asked).toEqual(['/notifications/recent']);
  toEnd();
  await vi.waitFor(() => expect(titles()).toHaveLength(35));
  expect(titles().at(-1)).toBe('Notification 31');
  expect(root.querySelector('.more')).toBeNull();
  toEnd();
  await new Promise(requestAnimationFrame);
  expect(asked).toHaveLength(2);
});

test('waits for a click after older ones could not be read, and keeps the list', async () => {
  let works = false;
  const { asked, popover, root, titles, toEnd } = bell((path) =>
    !path.includes('cursor') ? page(60, 30, 'c1') : works ? page(30, 30) : undefined,
  );
  popover.showPopover();
  await vi.waitFor(() => expect(titles()).toHaveLength(30));
  toEnd();
  const retry = await vi.waitFor(() => {
    const button = root.querySelector<HTMLButtonElement>('.more button');
    expect(button).not.toBeNull();
    return button!;
  });
  expect(titles()).toHaveLength(30);
  expect(asked).toHaveLength(2);
  works = true;
  retry.click();
  await vi.waitFor(() => expect(titles()).toHaveLength(60));
});

test('starts over from the latest when it opens again', async () => {
  const { list, popover, titles, toEnd } = bell((path) =>
    path.includes('cursor') ? page(30, 30) : page(60, 30, 'c1'),
  );
  popover.showPopover();
  await vi.waitFor(() => expect(titles()).toHaveLength(30));
  toEnd();
  await vi.waitFor(() => expect(titles()).toHaveLength(60));
  popover.hidePopover();
  popover.showPopover();
  await vi.waitFor(() => expect(titles()).toHaveLength(30));
  expect(list.scrollTop).toBe(0);
});
