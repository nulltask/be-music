import htmx from 'htmx.org';
import { expect, test, vi } from 'vite-plus/test';
import { mountNavigation } from './navigation.ts';

test('requests a view transition only for page swaps that move a header underline and allow motion', async () => {
  const header = (path: string) => `<a href="${path}"><span data-nav-underline="section"></span></a>`;
  const link = document.createElement('nav');
  link.innerHTML = header('/tracks');
  document.body.append(link);
  mountNavigation({ leaving: vi.fn(), arrived: vi.fn() });
  const media = vi.spyOn(window, 'matchMedia');
  // Inspect the real htmx swap plan without replacing the test runner's body.
  async function transitionFor(path: string, target: HTMLElement) {
    let transition: boolean | undefined;
    document.addEventListener(
      'htmx:before:swap',
      (event) => {
        event.preventDefault();
        transition = (event as CustomEvent<{ tasks: { swapSpec: { transition?: boolean } }[] }>).detail.tasks[0]
          ?.swapSpec.transition;
      },
      { once: true },
    );
    await htmx.swap({ sourceElement: document.body, target, swap: 'outerSync', text: `<body>${header(path)}</body>` });
    return transition;
  }
  try {
    media.mockReturnValue({ matches: true } as MediaQueryList);
    expect(await transitionFor('/packages', document.body)).toBe(true);
    expect(await transitionFor('/tracks', document.body)).toBeFalsy();
    expect(await transitionFor('/packages', link)).toBeFalsy();
    media.mockReturnValue({ matches: false } as MediaQueryList);
    expect(await transitionFor('/packages', document.body)).toBeFalsy();
  } finally {
    media.mockRestore();
    link.remove();
  }
});

test('Back gives up the page still loading', async () => {
  const start = location.href;
  const main = document.createElement('main');
  main.innerHTML = '<p>first</p><a href="/tracks">Tracks</a>';
  document.body.append(main);
  const swapped = vi.fn((event: Event) => event.preventDefault());
  document.addEventListener('htmx:before:swap', swapped);
  let answer!: (response: Response) => void;
  let signal: AbortSignal | null | undefined;
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
    signal = init.signal;
    return new Promise<Response>((resolve) => (answer = resolve));
  });
  try {
    // States of the test's own, which htmx leaves alone.
    history.pushState({}, '', start);
    history.pushState({}, '', start);
    main.querySelector('a')!.click();
    expect(signal?.aborted).toBe(false);
    const back = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
    history.back();
    await back;
    expect(signal?.aborted).toBe(true);
    const page = `<!doctype html><html>${document.head.outerHTML}<body><main>tracks</main></body></html>`;
    answer(new Response(page, { headers: { 'content-type': 'text/html' } }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(swapped).not.toHaveBeenCalled();
    expect(location.href).toBe(start);
  } finally {
    document.removeEventListener('htmx:before:swap', swapped);
    vi.unstubAllGlobals();
    main.remove();
  }
});

test('a followed link shows that its page is loading', async () => {
  const link = document.createElement('a');
  link.href = '/tracks';
  document.body.append(link);
  const swapped = vi.fn((event: Event) => event.preventDefault());
  document.addEventListener('htmx:before:swap', swapped);
  let answer!: (response: Response) => void;
  vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => (answer = resolve)));
  const bar = () => document.querySelector('.be-music-activity');
  const start = location.href;
  try {
    link.click();
    await vi.waitFor(() => expect(bar()).not.toBeNull());
    const page = `<!doctype html><html>${document.head.outerHTML}<body><main>tracks</main></body></html>`;
    answer(new Response(page, { headers: { 'content-type': 'text/html' } }));
    await vi.waitFor(() => expect(bar()).toBeNull());
  } finally {
    history.replaceState({}, '', start);
    document.removeEventListener('htmx:before:swap', swapped);
    vi.unstubAllGlobals();
    link.remove();
  }
});
