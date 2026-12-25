import { IMAGES } from './images.generated.ts';

/** The image a path names, by its content hash, or `undefined` for any other path. */
export function imageResponse(pathname: string): Response | undefined {
  const image = Object.values(IMAGES).find(({ path }) => path === pathname);
  if (image === undefined) return undefined;
  return new Response(
    Uint8Array.from(atob(image.base64), (char) => char.charCodeAt(0)),
    {
      headers: {
        'content-type': image.contentType,
        'cache-control': 'public, max-age=31536000, immutable',
        'x-content-type-options': 'nosniff',
      },
    },
  );
}
