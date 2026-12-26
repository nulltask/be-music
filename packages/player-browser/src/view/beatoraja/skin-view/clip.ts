import { Graphics, type Container } from 'pixi.js';
import type { BeatorajaDestinationGroup } from '@be-music/skin-beatoraja';
import type { BeatorajaSpriteProps } from '../../../skin/beatoraja/render.ts';

/** Whether a destination has a clip at any time (`clip_x` … `clip_h`). */
export function hasBeatorajaClip(group: BeatorajaDestinationGroup): boolean {
  return group.dst.some((keyframe) => keyframe.clip !== undefined);
}

/** Cuts what a container draws to its destination's clip (`Skin.drawObject`). The clip does not turn with the sprite. */
export class BeatorajaClipMask {
  private readonly container: Container;
  private readonly rect = new Graphics({ label: 'clip-mask' }).rect(0, 0, 1, 1).fill(0xffffff);

  constructor(container: Container) {
    this.container = container;
    container.addChild(this.rect);
    this.set(undefined);
  }

  set(clip: BeatorajaSpriteProps['clip']): void {
    this.rect.visible = clip !== undefined;
    if (clip !== undefined) {
      this.rect.position.set(clip.x, clip.y);
      this.rect.scale.set(clip.width, clip.height);
    }
    const mask = clip === undefined ? null : this.rect;
    if (this.container.mask !== mask) this.container.mask = mask;
  }

  dispose(): void {
    this.container.mask = null;
    this.rect.destroy();
  }
}
