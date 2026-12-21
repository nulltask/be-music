import { expect, test, vi } from 'vite-plus/test';
import type { GamepadMenuEvent } from '@be-music/player-browser';
import { controlDialog } from './dialog-gamepad.ts';
test('only fresh 1P presses control the foreground dialog and closing stops the sampler', async () => {
  const dialog = document.createElement('dialog');
  const button = document.createElement('button');
  dialog.append(button);
  document.body.append(dialog);
  dialog.showModal();
  const confirm = vi.fn(),
    back = vi.fn(),
    stop = vi.fn();
  let press!: (event: GamepadMenuEvent) => void;
  controlDialog(dialog, confirm, back, {
    start(listener) {
      press = listener;
    },
    stop,
  });
  const first = { button: 'key1', side: '1P', type: 'down', repeat: false, timeStamp: 0 } as const;
  try {
    press({ ...first, type: 'up' });
    press({ ...first, side: '2P' });
    press({ ...first, repeat: true });
    expect(confirm).not.toHaveBeenCalled();
    press(first);
    press({ ...first, button: 'key2' });
    expect(confirm).toHaveBeenCalledOnce();
    expect(back).toHaveBeenCalledOnce();
    const done = new Promise<void>((resolve) => dialog.addEventListener('close', () => resolve(), { once: true }));
    dialog.close();
    press(first);
    await done;
    expect(stop).toHaveBeenCalledOnce();
    expect(confirm).toHaveBeenCalledOnce();
  } finally {
    dialog.remove();
  }
});
