import { expect, it, vi } from 'vite-plus/test';
import { dragPreview } from './drag-preview.ts';

it('copies the entire row, keeps the grab point under the pointer and fits tall rows on screen', () => {
  const field = { removeAttribute: vi.fn() };
  const copy = {
    dataset: {},
    style: {},
    classList: { add: vi.fn() },
    setAttribute: vi.fn(),
    querySelectorAll: () => [field],
    removeAttribute: vi.fn(),
    remove: vi.fn(),
  };
  const cloneNode = vi.fn(() => copy);
  const source = {
    cloneNode,
    getBoundingClientRect: () => ({ left: 20, top: 40, width: 360, height: 200 }),
  } as unknown as HTMLElement;
  const append = vi.fn();
  vi.stubGlobal('document', { body: { append } });
  vi.stubGlobal('innerWidth', 400);
  vi.stubGlobal('innerHeight', 600);
  try {
    const preview = dragPreview(source, 50, 60);
    expect(cloneNode).toHaveBeenCalledWith(true);
    expect(append).toHaveBeenCalledWith(copy);
    expect(copy).toMatchObject({ inert: true, style: { width: '360px' } });
    expect(field.removeAttribute).toHaveBeenCalledWith('form');
    preview.place(60, 210);
    expect(copy.style).toMatchObject({ transform: 'translate3d(30px,190px,0) scale(1)' });
    preview.remove();
    expect(copy.remove).toHaveBeenCalledOnce();
    vi.stubGlobal('innerHeight', 100);
    dragPreview(source, 50, 60).place(390, 80);
    expect(copy.style).toMatchObject({ transform: 'translate3d(220px,0px,0) scale(0.5)' });
  } finally {
    vi.unstubAllGlobals();
  }
});
