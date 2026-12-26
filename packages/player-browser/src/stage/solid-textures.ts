import { BufferImageSource, Texture } from 'pixi.js';

/**
 * An opaque black texture of one pixel, `Texture.WHITE`'s counterpart. Like it, it is shared: `destroy` does nothing,
 * so a texture store may hold it among its own.
 */
export const BLACK_TEXTURE: Texture = createBlackTexture();

function createBlackTexture(): Texture {
  const source = new BufferImageSource({ resource: new Uint8Array([0, 0, 0, 255]), width: 1, height: 1 });
  source.label = 'BLACK';
  const texture = new Texture({ source, label: 'BLACK' });
  texture.destroy = () => undefined;
  return texture;
}
