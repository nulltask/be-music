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
