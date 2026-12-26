import { type Container, Graphics } from 'pixi.js';

/** Keep the skin's cover order and leave judgments and other foreground elements in place. */
export function mountOverflow(
  parent: Container,
  markers: Container,
  notes: Container,
  bga: readonly Container[],
  covers: readonly Container[],
) {
  for (const cover of covers) {
    parent.removeChild(cover);
    parent.addChildAt(cover, parent.getChildIndex(markers));
  }
  for (const surface of bga) parent.addChildAt(surface, parent.getChildIndex(markers));
  const mask = parent.addChild(new Graphics());
  mask.visible = false;
  return {
    update(
      width: number,
      bounds: { topY: number; bottomY: number } | undefined,
      cover: { sudden: number; hidden: number; lift: number } | undefined,
    ) {
      mask.clear();
      if (!bounds || !cover || !(cover.sudden || cover.hidden || cover.lift)) {
        notes.mask = null;
        mask.visible = false;
        return;
      }
      const height = bounds.bottomY - bounds.topY;
      const bottom = height * (cover.hidden + cover.lift);
      if (cover.sudden) mask.rect(0, bounds.topY, width, height * cover.sudden);
      if (bottom) mask.rect(0, bounds.bottomY - bottom, width, bottom);
      mask.fill(0xffffff);
      mask.visible = true;
      if (!notes.mask) notes.setMask({ mask, inverse: true });
    },
    dispose() {
      notes.mask = null;
      mask.destroy();
    },
  };
}
