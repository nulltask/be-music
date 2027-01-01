import { expect, test, vi } from 'vite-plus/test';
import './embed.ts';
import { COPIED_MS } from './copy.ts';

test('share links select on click and give feedback for blocked and successful copies', async () => {
  const row = document.createElement('div');
  row.dataset.shareRow = '';
  row.innerHTML =
    '<input readonly value="https://registry.example/track"><registry-embed-copy data-label="Copy link" data-name="Copy link to the track page" data-copied="Copied" data-failed="Copy manually"></registry-embed-copy>';
  const write = vi
    .spyOn(navigator.clipboard, 'writeText')
    .mockRejectedValueOnce(new Error('blocked'))
    .mockResolvedValue(undefined);
  vi.useFakeTimers();
  try {
    document.body.append(row);
    const field = row.querySelector('input')!;
    const button = row.querySelector('button')!;
    const status = row.querySelector('[role=status]')!;
    // Both labels are laid out, so the button keeps its width; the class hides the one that does not apply.
    const shown = () => [...button.querySelectorAll('.grid > span:not(.invisible)')].map((label) => label.textContent);
    field.click();
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
    field.setSelectionRange(0, 0);
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(status.textContent).toContain('Copy manually');
    expect(status.querySelector('svg')).not.toBeNull();
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
    button.click();
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(write).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenCalledWith(field.value);
    expect(status.textContent).toContain('Copied');
    expect(button.disabled).toBe(true);
    expect(shown()).toEqual(['Copied']);
    expect(button.hasAttribute('aria-label')).toBe(false);
    await vi.advanceTimersByTimeAsync(COPIED_MS);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-label')).toBe('Copy link to the track page');
    expect(shown()).toEqual(['Copy link']);
  } finally {
    row.remove();
    write.mockRestore();
    vi.useRealTimers();
  }
});
