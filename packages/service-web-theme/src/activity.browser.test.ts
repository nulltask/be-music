import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { loadsPage, showActivity, startAction, watchPageLoads } from './activity.ts';

const bar = () => document.querySelector('.be-music-activity');

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
  document.body.replaceChildren();
});

test('the bar waits a moment, so a quick answer never shows it', () => {
  const finish = showActivity();
  vi.advanceTimersByTime(100);
  finish();
  vi.advanceTimersByTime(1000);
  expect(bar()).toBeNull();
});

test('the bar stays until the last wait is over, and through one that follows at once', () => {
  const [first, second] = [showActivity(), showActivity()];
  vi.advanceTimersByTime(150);
  const shown = bar();
  expect(shown?.matches(':popover-open')).toBe(true);
  first();
  // Ending a wait twice does not end another's.
  first();
  vi.advanceTimersByTime(1000);
  expect(bar()).toBe(shown);
  second();
  const third = showActivity();
  vi.advanceTimersByTime(1000);
  expect(bar()).toBe(shown);
  third();
  vi.advanceTimersByTime(100);
  expect(bar()).toBeNull();
});

test('the bar outlives a swap of the body', () => {
  const finish = showActivity();
  vi.advanceTimersByTime(150);
  expect(document.body.contains(bar())).toBe(false);
  finish();
});

const navigation = {
  downloadRequest: null,
  hashChange: false,
  destination: { sameDocument: false, url: 'https://a/' },
};
test.each([
  ['another page', navigation, true],
  ['a file to save', { ...navigation, downloadRequest: '' }, false],
  ['a fragment', { ...navigation, hashChange: true }, false],
  ['the same document', { ...navigation, destination: { sameDocument: true, url: 'https://a/' } }, false],
  ['a mail app', { ...navigation, destination: { sameDocument: false, url: 'mailto:a@example.com' } }, false],
])('tells %s apart', (_name, event, loads) => {
  expect(loadsPage(event)).toBe(loads);
});

/** A window whose navigations the test starts, and a button in the page. */
function pageLoads() {
  const view = Object.assign(new EventTarget(), { navigation: new EventTarget() });
  watchPageLoads(view as unknown as Window & typeof globalThis);
  const button = document.createElement('button');
  document.body.append(button);
  return {
    view,
    button,
    navigate(prevented = false) {
      const controller = new AbortController();
      const event = Object.assign(new Event('navigate', { cancelable: true }), {
        ...navigation,
        signal: controller.signal,
      });
      view.navigation.dispatchEvent(event);
      if (prevented) event.preventDefault();
      return controller;
    },
  };
}
const settle = () => Promise.resolve().then(() => Promise.resolve());

test('a button comes back when its action is over', async () => {
  const { button } = pageLoads();
  const finish = startAction(button);
  expect([button.disabled, button.ariaBusy]).toEqual([true, 'true']);
  finish();
  await settle();
  expect([button.disabled, button.ariaBusy]).toEqual([false, null]);
});

test.each(['stopped', 'left and come back to'])('a button stays busy until the page load is %s', async (how) => {
  const { view, button, navigate } = pageLoads();
  const finish = startAction(button);
  const load = navigate();
  finish();
  await settle();
  vi.advanceTimersByTime(1000);
  expect([button.disabled, bar() !== null]).toEqual([true, true]);
  if (how === 'stopped') load.abort();
  else view.dispatchEvent(new Event('pageshow'));
  vi.advanceTimersByTime(100);
  expect([button.disabled, bar()]).toEqual([false, null]);
});

test('a newer page load takes over from the one it replaces', async () => {
  const { button, navigate } = pageLoads();
  const finish = startAction(button);
  const first = navigate();
  await settle();
  const second = navigate();
  await settle();
  first.abort();
  finish();
  await settle();
  expect(button.disabled).toBe(true);
  second.abort();
  expect(button.disabled).toBe(false);
});

test('a navigation the page cancels is no page load', async () => {
  const { navigate } = pageLoads();
  navigate(true);
  await settle();
  vi.advanceTimersByTime(1000);
  expect(bar()).toBeNull();
});
