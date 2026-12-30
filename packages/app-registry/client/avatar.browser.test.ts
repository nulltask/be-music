import { expect, test, vi } from 'vite-plus/test';
import { AVATAR_SIZE, mountAvatarShrink } from './avatar.ts';

test('shrinks the image given to a field that came in after the page was set up', async () => {
  mountAvatarShrink(document);
  const form = document.createElement('form');
  form.innerHTML = '<input type="file" data-avatar-shrink><button type="submit">Upload</button>';
  document.body.append(form);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 400;
    canvas.getContext('2d')!.fillRect(0, 0, 600, 400);
    const image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    const chosen = new DataTransfer();
    chosen.items.add(new File([image!], 'photo.png', { type: 'image/png' }));
    const input = form.querySelector('input')!;
    input.files = chosen.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(input.files?.[0]?.name).toBe('avatar.webp'));
    const shrunk = await createImageBitmap(input.files![0]!);
    expect([shrunk.width, shrunk.height]).toEqual([AVATAR_SIZE, AVATAR_SIZE]);
    await vi.waitFor(() => expect(form.querySelector('button')!.disabled).toBe(false));
  } finally {
    form.remove();
  }
});
