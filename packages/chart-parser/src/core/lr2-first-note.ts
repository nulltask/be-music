import { readLR2ObjectKind } from '@be-music/chart-model';
import type { BeMusicEvent } from '@be-music/chart-source';

interface LineObject {
  event: BeMusicEvent;
  position: number;
  order: number;
}

/** What one of LR2's channel tables makes of the lines so far. */
interface Reading {
  readonly pms: boolean;
  /** The first object of the first line with visible notes. */
  first: LineObject | undefined;
  /** The place of the first visible note of the chart. */
  firstNote: number;
  /** The earliest object, other than a visible note, on a line below that of `first`. */
  below: LineObject | undefined;
}

/**
 * Finds the objects whose line order tells LR2's first note, which its NONSTOP courses place a stage by: LR2 goes along
 * the lines of the file, and from the first one with visible notes on every earlier object it meets moves the first note
 * there. Where that ends before the first visible note, {@link stamp} gives the two objects it takes their line order.
 */
export class LR2FirstNoteLines {
  private readonly readings = [false, true].map((pms): Reading => ({
    pms,
    first: undefined,
    firstNote: Number.POSITIVE_INFINITY,
    below: undefined,
  }));

  /** Takes a line outside control flow, by the first of its objects. */
  add(event: BeMusicEvent, order: number): void {
    const position = event.measure + event.position[0] / event.position[1];
    for (const reading of this.readings) {
      const kind = readLR2ObjectKind(event.channel, reading.pms);
      if (kind === 'note') {
        reading.first ??= { event, position, order };
        reading.firstNote = Math.min(reading.firstNote, position);
      } else if (kind === 'other' && reading.first !== undefined) {
        if (reading.below === undefined || position < reading.below.position)
          reading.below = { event, position, order };
      }
    }
  }

  stamp(): void {
    for (const { first, firstNote, below } of this.readings) {
      if (first === undefined || below === undefined || below.position >= firstNote) continue;
      first.event.bmsLineOrder = first.order;
      below.event.bmsLineOrder = below.order;
    }
  }
}
