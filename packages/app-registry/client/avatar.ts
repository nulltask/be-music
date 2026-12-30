/**
 * A Team's avatar upload: the chosen image becomes a 256 px WebP square before the form posts it, as Accounts does for
 * an Account's avatar, so a photo fits the Registry's 128 KB limit (src/publishers/team-avatars.ts). Without this
 * script, or where the browser cannot encode WebP, the form sends the file as chosen.
 */

/** The side of the square the avatar is drawn at. */
export const AVATAR_SIZE = 256;

/** The centred square of a `width` by `height` image that the avatar keeps. */
export function centerSquare(width: number, height: number): { x: number; y: number; size: number } {
  const size = Math.min(width, height);
  return { x: (width - size) / 2, y: (height - size) / 2, size };
}

async function shrink(file: File): Promise<File | undefined> {
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = AVATAR_SIZE;
    const context = canvas.getContext('2d');
    if (context === null) return undefined;
    const { x, y, size } = centerSquare(image.width, image.height);
    context.drawImage(image, x, y, size, size, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
    // A browser that cannot encode WebP hands back a PNG; send the original rather than a larger file.
    if (blob === null || blob.type !== 'image/webp') return undefined;
    return new File([blob], 'avatar.webp', { type: 'image/webp' });
  } finally {
    image.close();
  }
}

/**
 * Shrinks the file an `input[data-avatar-shrink]` is given, in place of the one chosen. The listener sits on the root, so
 * it serves the inputs a navigation or an in-place update brings in too.
 */
export function mountAvatarShrink(root: Document): void {
  root.addEventListener('change', ({ target: input }) => {
    if (!(input instanceof HTMLInputElement) || !input.matches('input[type=file][data-avatar-shrink]')) return;
    const file = input.files?.[0];
    if (file === undefined || file.name === 'avatar.webp') return;
    const submit = input.form?.querySelector<HTMLButtonElement>('button[type=submit]');
    if (submit) submit.disabled = true;
    void shrink(file)
      .then((shrunk) => {
        if (shrunk === undefined) return;
        const files = new DataTransfer();
        files.items.add(shrunk);
        input.files = files.files;
      })
      .catch(() => {
        // An image the browser cannot decode goes as chosen; the Registry tells what is wrong with it.
      })
      .finally(() => {
        if (submit) submit.disabled = false;
      });
  });
}
