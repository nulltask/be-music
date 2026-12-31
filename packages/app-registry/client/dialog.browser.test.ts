import { expect, test } from 'vite-plus/test';
import { mountDialogFrames, mountDialogOpeners } from './dialog.ts';

test('closing a dialog stops what its frame plays and loads it afresh on the next opening', async () => {
  const dialog = document.createElement('dialog');
  dialog.innerHTML = '<iframe src="about:blank" title="Preview" loading="lazy"></iframe>';
  dialog.id = 'framed';
  const opener = document.createElement('button');
  opener.dataset['dialogOpen'] = 'framed';
  document.body.append(dialog, opener);
  mountDialogOpeners(document);
  mountDialogFrames(document);
  const first = dialog.querySelector('iframe')!;
  try {
    opener.click();
    expect(dialog.open).toBe(true);
    dialog.close();
    await expect.poll(() => first.isConnected).toBe(false);
    const next = dialog.querySelector('iframe')!;
    expect(next.hasAttribute('src')).toBe(false);
    expect(next.title).toBe('Preview');
    opener.click();
    expect(next.getAttribute('src')).toBe('about:blank');
    expect(next.dataset['src']).toBeUndefined();
  } finally {
    dialog.remove();
    opener.remove();
  }
});
