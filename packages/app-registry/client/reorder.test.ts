import { expect, it, vi } from 'vite-plus/test';
import { dragPreview } from './drag-preview.ts';
import { startReorder } from './reorder.ts';

const preview = vi.hoisted(() => ({ place: vi.fn(), remove: vi.fn() }));
vi.mock('./drag-preview.ts', () => ({ dragPreview: vi.fn(() => preview) }));

it('commits only a drop within the list and releases capture on cancellation', () => {
  const events = new EventTarget();
  const frame = vi.fn(() => 1);
  vi.stubGlobal('window', events);
  vi.stubGlobal('document', events);
  vi.stubGlobal('requestAnimationFrame', frame);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  try {
    const list = { getBoundingClientRect: () => ({ left: 0, right: 200, bottom: 300 }) };
    const rows = [0, 1, 2].map((index) => ({
      classList: { add: vi.fn(), remove: vi.fn() },
      parentElement: list,
      getBoundingClientRect: () => ({ top: index * 100, bottom: (index + 1) * 100 }),
    })) as unknown as HTMLElement[];
    const release = vi.fn();
    const grip = Object.assign(new EventTarget(), {
      style: { removeProperty: vi.fn() },
      classList: { add: vi.fn(), remove: vi.fn() },
      isConnected: true,
      setPointerCapture: vi.fn(),
      hasPointerCapture: () => true,
      releasePointerCapture: release,
    }) as unknown as HTMLElement;
    const pointer = (type: string, y: number, x = 30) =>
      Object.assign(new Event(type), {
        pointerId: 5,
        isPrimary: true,
        button: 0,
        clientX: x,
        clientY: y,
      }) as PointerEvent;
    const move = vi.fn();
    const drag = () => {
      startReorder(pointer('pointerdown', 20), grip, rows, 0, move);
      grip.dispatchEvent(pointer('pointermove', 250));
    };
    drag();
    expect(dragPreview).toHaveBeenCalledWith(rows[0], 30, 20);
    expect(preview.place).toHaveBeenCalledWith(30, 250);
    events.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
    grip.dispatchEvent(pointer('pointerup', 250));
    drag();
    grip.dispatchEvent(pointer('pointercancel', 250));
    drag();
    grip.dispatchEvent(pointer('pointerup', 250, 300));
    drag();
    grip.dispatchEvent(pointer('pointerup', 30));
    expect(move).not.toHaveBeenCalled();
    drag();
    grip.dispatchEvent(pointer('pointerup', 250));
    expect(move).toHaveBeenCalledExactlyOnceWith(2);
    expect(release).toHaveBeenCalledTimes(5);
    expect(preview.remove).toHaveBeenCalledTimes(5);
  } finally {
    vi.unstubAllGlobals();
  }
});
